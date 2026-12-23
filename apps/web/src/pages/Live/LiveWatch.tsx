import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { Ban, Eye, MoreVertical, Radio, ShieldAlert, Volume2, VolumeX, WifiOff, X } from 'lucide-react';
import { hapticSuccess, showAlert, showConfirm } from '../../telegram.js';
import { useNativeBack } from '../../hooks/useNativeBack.js';
import { errorCode } from '../../components/chat/api.js';
import {
  joinStream,
  JoinedStream,
  leaveStream,
  LiveChannel,
  LiveChatMessage,
  LiveEvent,
  sendChat,
  sendReaction,
  sendSignal,
} from '../../components/live/api.js';
import { liveSupported, P2PViewer, PeerState } from '../../components/live/media.js';
import {
  FloatingReactions,
  LiveChatList,
  LiveComposer,
  liveDuration,
  useFloatingReactions,
} from '../../components/live/LiveOverlay.js';

type Phase = 'joining' | 'watching' | 'full' | 'ended' | 'removed' | 'missing' | 'error' | 'unsupported';

const SLOW_CONNECT_MS = 15_000;

export default function LiveWatch() {
  const { id } = useParams();
  const streamId = Number(id);
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const viewerRef = useRef<P2PViewer | null>(null);
  const channelRef = useRef<LiveChannel | null>(null);
  const sessionRef = useRef<string | null>(null);
  const joinedRef = useRef(false);

  const [phase, setPhase] = useState<Phase>(liveSupported() ? 'joining' : 'unsupported');
  const [info, setInfo] = useState<JoinedStream | null>(null);
  const [peerState, setPeerState] = useState<PeerState>('connecting');
  const [slow, setSlow] = useState(false);
  const [muted, setMuted] = useState(true);
  const [viewers, setViewers] = useState(0);
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [menu, setMenu] = useState(false);
  const [now, setNow] = useState(Date.now());
  const reactions = useFloatingReactions();

  const stop = useCallback(() => {
    channelRef.current?.stop();
    channelRef.current = null;
    viewerRef.current?.close();
    viewerRef.current = null;
  }, []);

  const finishWith = useCallback((next: Phase) => {
    stop();
    joinedRef.current = false;
    setPhase(next);
  }, [stop]);

  const join = useCallback(async () => {
    stop();
    setPhase('joining');
    setPeerState('connecting');
    setSlow(false);
    try {
      const joined = await joinStream(streamId);
      joinedRef.current = true;
      sessionRef.current = joined.session ?? null;
      setInfo(joined);
      setViewers(joined.viewers);
      const viewer = new P2PViewer(
        joined.host.id,
        joined.iceServers,
        (to, session, kind, sdp) => sendSignal(streamId, to, session, kind, sdp),
        (stream) => {
          const video = videoRef.current;
          if (!video) return;
          if (video.srcObject !== stream) video.srcObject = stream;
          void video.play().catch(() => undefined);
        },
        setPeerState,
      );
      viewerRef.current = viewer;
      const handle = (event: LiveEvent) => {
        switch (event.type) {
          case 'signal':
            if (event.data.kind === 'offer' && event.data.sdp && event.data.session === sessionRef.current) {
              void viewer.handleOffer(event.data.session, event.data.sdp);
            }
            break;
          case 'chat':
            setMessages((list) => [...list.slice(-79), event.data]);
            break;
          case 'reaction':
            reactions.add(event.data.emoji);
            break;
          case 'joined':
          case 'left':
            setViewers(event.data.viewers);
            break;
          case 'removed':
            finishWith('removed');
            break;
          case 'ended':
            finishWith('ended');
            break;
          default:
            break;
        }
      };
      const channel = new LiveChannel(streamId, joined.cursor, {
        onEvent: handle,
        onReset: () => void join(),
        onViewers: setViewers,
      });
      channelRef.current = channel;
      channel.start();
      setPhase('watching');
    } catch (err) {
      const code = errorCode(err);
      if (code === 'LIVE_FULL') setPhase('full');
      else if (code === 'LIVE_ENDED') setPhase('ended');
      else if (code === 'LIVE_REMOVED') setPhase('removed');
      else if (code === 'LIVE_NOT_FOUND') setPhase('missing');
      else setPhase('error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamId, stop, finishWith]);

  useEffect(() => {
    if (!liveSupported()) return;
    void join();
    return () => {
      stop();
      if (joinedRef.current) void leaveStream(streamId).catch(() => undefined);
      joinedRef.current = false;
    };
  }, [join, stop, streamId]);

  // A connection that takes long usually means the networks can't reach each other directly
  useEffect(() => {
    if (phase !== 'watching' || peerState === 'connected') {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), SLOW_CONNECT_MS);
    return () => clearTimeout(timer);
  }, [phase, peerState]);

  useEffect(() => {
    if (phase !== 'watching') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  const close = () => navigate(-1);
  useNativeBack(close);

  const toggleSound = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !muted;
    void video.play().catch(() => undefined);
    setMuted(!muted);
  };

  const send = async (text: string) => {
    try {
      await sendChat(streamId, text);
      return true;
    } catch (err) {
      if (errorCode(err) === 'LIVE_TOO_FAST') return false;
      return false;
    }
  };

  const react = (emoji: string) => {
    reactions.add(emoji);
    void sendReaction(streamId, emoji).catch(() => undefined);
  };

  const report = async () => {
    setMenu(false);
    if (!info || !(await showConfirm(`Пожаловаться на эфир ${info.host.displayName}?`))) return;
    try {
      await axios.post('/social/reports', {
        targetUserId: info.host.id,
        reason: 'INAPPROPRIATE_CONTENT',
        description: `Прямой эфир #${streamId}${info.title ? `: ${info.title}` : ''}`,
      });
      hapticSuccess();
      void showAlert('Жалоба отправлена. Спасибо!');
    } catch {
      void showAlert('Не удалось отправить жалобу.');
    }
  };

  const block = async () => {
    setMenu(false);
    if (!info || !(await showConfirm(`Заблокировать ${info.host.displayName}? Вы больше не увидите друг друга.`))) return;
    try {
      await axios.post(`/social/blocks/${info.host.id}`);
      navigate('/live', { replace: true });
    } catch {
      void showAlert('Не удалось заблокировать.');
    }
  };

  const notice = (() => {
    switch (phase) {
      case 'full':
        return { title: 'Эфир заполнен', text: `В эфире уже максимум зрителей. Попробуйте чуть позже, когда кто-нибудь выйдет.`, retry: true };
      case 'ended':
        return { title: 'Эфир завершён', text: 'Автор закончил трансляцию.', retry: false };
      case 'removed':
        return { title: 'Вы не можете смотреть этот эфир', text: 'Автор удалил вас из эфира.', retry: false };
      case 'missing':
        return { title: 'Эфир не найден', text: 'Возможно, он уже закончился.', retry: false };
      case 'error':
        return { title: 'Не удалось открыть эфир', text: 'Проверьте интернет и попробуйте снова.', retry: true };
      case 'unsupported':
        return { title: 'Эфир не поддерживается', text: 'Обновите Telegram или откройте app.spotchat.uz в браузере.', retry: false };
      default:
        return null;
    }
  })();

  return (
    <div className="fixed inset-0 bg-black text-white overflow-hidden">
      <video ref={videoRef} autoPlay playsInline muted={muted} className="absolute inset-0 w-full h-full object-cover" />
      <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/60 to-transparent pointer-events-none" />
      <div className="absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-black/70 to-transparent pointer-events-none" />

      {/* Top bar */}
      <div className="absolute safe-top-4 left-4 right-4 z-30 flex items-center justify-between space-x-3">
        <div className="flex items-center space-x-2.5 min-w-0">
          {info?.host.avatarUrl ? (
            <img src={info.host.avatarUrl} alt="" className="w-9 h-9 rounded-full object-cover border-2 border-red-600" />
          ) : (
            <div className="w-9 h-9 rounded-full bg-white/20 border-2 border-red-600 flex items-center justify-center font-bold">
              {info?.host.displayName.slice(0, 1).toUpperCase() ?? ''}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate drop-shadow">{info?.host.displayName ?? 'Прямой эфир'}</p>
            {info?.title && <p className="text-xs text-white/75 truncate drop-shadow">{info.title}</p>}
          </div>
        </div>
        <div className="flex items-center space-x-2 flex-shrink-0">
          {phase === 'watching' && info && (
            <>
              <span className="px-2 py-0.5 rounded bg-red-600 text-[11px] font-bold">LIVE</span>
              <span className="flex items-center space-x-1 text-xs bg-black/40 px-2 py-0.5 rounded">
                <Eye size={13} />
                <span className="tabular-nums">{viewers}</span>
              </span>
              <span className="text-xs tabular-nums drop-shadow">{liveDuration(info.startedAt, now)}</span>
            </>
          )}
          {info && (
            <button onClick={() => setMenu(true)} className="w-9 h-9 rounded-full bg-black/40 flex items-center justify-center" aria-label="Ещё">
              <MoreVertical size={18} />
            </button>
          )}
          <button onClick={close} className="w-9 h-9 rounded-full bg-black/40 flex items-center justify-center" aria-label="Закрыть">
            <X size={18} />
          </button>
        </div>
      </div>

      {phase === 'joining' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center">
          <div className="w-10 h-10 rounded-full border-4 border-white/20 border-t-white animate-spin" />
        </div>
      )}

      {phase === 'watching' && peerState !== 'connected' && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-8 text-center space-y-3">
          {peerState === 'failed' || slow ? (
            <>
              <WifiOff size={36} className="text-white/70" />
              <p className="text-sm text-white/85 leading-relaxed max-w-xs">
                Не получается подключиться к видео. Иногда сеть (мобильный оператор или Wi‑Fi) не пропускает прямое соединение.
                Попробуйте другую сеть или ещё раз.
              </p>
              <button onClick={() => void join()} className="px-5 py-2.5 rounded-full bg-white text-black text-sm font-semibold">
                Повторить
              </button>
            </>
          ) : (
            <>
              <div className="w-10 h-10 rounded-full border-4 border-white/20 border-t-white animate-spin" />
              <p className="text-xs text-white/70">Подключение к эфиру…</p>
            </>
          )}
        </div>
      )}

      {phase === 'watching' && peerState === 'connected' && muted && (
        <button
          onClick={toggleSound}
          className="absolute z-30 left-1/2 -translate-x-1/2 top-1/3 flex items-center space-x-2 px-4 py-2 rounded-full bg-black/55 text-sm font-semibold"
        >
          <VolumeX size={18} />
          <span>Включить звук</span>
        </button>
      )}

      {notice && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-8 text-center space-y-3 bg-black/70">
          <Radio size={40} className="text-white/70" />
          <h2 className="text-xl font-bold">{notice.title}</h2>
          <p className="text-sm text-white/75 max-w-xs">{notice.text}</p>
          <div className="flex space-x-2 pt-2">
            {notice.retry && (
              <button onClick={() => void join()} className="px-5 py-2.5 rounded-full bg-white/15 text-sm font-semibold">
                Повторить
              </button>
            )}
            <button onClick={() => navigate('/live', { replace: true })} className="px-5 py-2.5 rounded-full bg-white text-black text-sm font-semibold">
              Другие эфиры
            </button>
          </div>
        </div>
      )}

      {phase === 'watching' && (
        <>
          <FloatingReactions items={reactions.items} />
          <div className="absolute inset-x-0 bottom-0 z-30 p-4 safe-footer space-y-3">
            <LiveChatList messages={messages} />
            <div className="flex items-end space-x-2">
              <div className="flex-1">
                <LiveComposer onSend={send} onReact={react} />
              </div>
              {!muted && (
                <button onClick={toggleSound} className="w-10 h-10 rounded-full bg-black/35 flex items-center justify-center" aria-label="Выключить звук">
                  <Volume2 size={18} />
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {menu && (
        <div className="absolute inset-0 z-40 bg-black/60 flex items-end" onClick={() => setMenu(false)}>
          <div className="w-full bg-tg-bg text-tg-text rounded-t-3xl p-4 safe-footer space-y-1 animate-slide-up" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => void report()} className="w-full flex items-center space-x-3 p-3 rounded-xl active:bg-tg-secondary-bg text-left">
              <ShieldAlert size={20} className="text-tg-hint" />
              <span className="text-sm font-medium">Пожаловаться</span>
            </button>
            <button onClick={() => void block()} className="w-full flex items-center space-x-3 p-3 rounded-xl active:bg-tg-secondary-bg text-left text-tg-destructive">
              <Ban size={20} />
              <span className="text-sm font-medium">Заблокировать автора</span>
            </button>
            <button onClick={() => setMenu(false)} className="w-full p-3 text-sm text-tg-hint">Отмена</button>
          </div>
        </div>
      )}
    </div>
  );
}
