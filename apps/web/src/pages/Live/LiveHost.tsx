import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, Eye, Mic, MicOff, RefreshCw, Radio, UserX, Users, X } from 'lucide-react';
import { hapticSuccess, hapticTap, showAlert, showConfirm } from '../../telegram.js';
import { useNativeBack } from '../../hooks/useNativeBack.js';
import { errorCode } from '../../components/chat/api.js';
import {
  endStream,
  joinStream,
  JoinedStream,
  LiveChannel,
  LiveChatMessage,
  LiveEvent,
  LiveViewer,
  removeViewer,
  sendChat,
  sendSignal,
  startStream,
} from '../../components/live/api.js';
import { cameraSupported, openCamera, openVideoOnly, P2PHost, PeerState } from '../../components/live/media.js';
import {
  FloatingReactions,
  LiveChatList,
  LiveComposer,
  liveDuration,
  useFloatingReactions,
} from '../../components/live/LiveOverlay.js';

type Phase = 'preview' | 'starting' | 'live' | 'ended';
type ViewerRow = LiveViewer & { state: PeerState };

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

export default function LiveHost() {
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const mediaRef = useRef<MediaStream | null>(null);
  const hostRef = useRef<P2PHost | null>(null);
  const channelRef = useRef<LiveChannel | null>(null);
  const streamRef = useRef<JoinedStream | null>(null);
  const wakeRef = useRef<WakeLockSentinelLike | null>(null);

  const [phase, setPhase] = useState<Phase>('preview');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [micOn, setMicOn] = useState(true);
  const [title, setTitle] = useState('');
  const [info, setInfo] = useState<JoinedStream | null>(null);
  const [viewers, setViewers] = useState<Map<number, ViewerRow>>(new Map());
  const [peak, setPeak] = useState(0);
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [showViewers, setShowViewers] = useState(false);
  const [now, setNow] = useState(Date.now());
  const reactions = useFloatingReactions();

  const attachPreview = (stream: MediaStream) => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      void videoRef.current.play().catch(() => undefined);
    }
  };

  // Camera preview
  useEffect(() => {
    if (!cameraSupported()) {
      setCameraError('Этот браузер не умеет транслировать видео. Обновите Telegram или откройте app.spotchat.uz.');
      return;
    }
    let cancelled = false;
    openCamera('user')
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaRef.current = stream;
        attachPreview(stream);
      })
      .catch(() => setCameraError('Нет доступа к камере или микрофону. Разрешите их в настройках и попробуйте снова.'));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (phase !== 'live') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  const setViewerState = (userId: number, state: PeerState) =>
    setViewers((map) => {
      const row = map.get(userId);
      if (!row || row.state === state) return map;
      const next = new Map(map);
      next.set(userId, { ...row, state });
      return next;
    });

  const offerTo = (viewer: LiveViewer) => {
    setViewers((map) => {
      const next = new Map(map);
      next.set(viewer.userId, { ...viewer, state: 'connecting' });
      setPeak((p) => Math.max(p, next.size));
      return next;
    });
    void hostRef.current?.addViewer(viewer.userId, viewer.session);
  };

  const dropViewer = (userId: number) => {
    hostRef.current?.removeViewer(userId);
    setViewers((map) => {
      if (!map.has(userId)) return map;
      const next = new Map(map);
      next.delete(userId);
      return next;
    });
  };

  const stopEverything = useCallback(() => {
    channelRef.current?.stop();
    channelRef.current = null;
    hostRef.current?.closeAll();
    hostRef.current = null;
    mediaRef.current?.getTracks().forEach((t) => t.stop());
    void wakeRef.current?.release().catch(() => undefined);
    wakeRef.current = null;
  }, []);

  const handleEvent = useCallback((event: LiveEvent) => {
    switch (event.type) {
      case 'joined':
        offerTo(event.data);
        break;
      case 'left':
        dropViewer(event.data.userId);
        break;
      case 'signal':
        if (event.data.kind === 'answer' && event.data.sdp) {
          void hostRef.current?.handleAnswer(event.data.from, event.data.session, event.data.sdp);
        } else if (event.data.kind === 'bye') {
          dropViewer(event.data.from);
        }
        break;
      case 'chat':
        setMessages((list) => [...list.slice(-79), event.data]);
        break;
      case 'reaction':
        reactions.add(event.data.emoji);
        break;
      case 'ended':
        stopEverything();
        setPhase('ended');
        break;
      default:
        break;
    }
    // reactions.add is stable enough: it only uses setState
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopEverything]);

  const listen = useCallback((joined: JoinedStream) => {
    channelRef.current?.stop();
    const channel = new LiveChannel(joined.id, joined.cursor, {
      onEvent: handleEvent,
      onReset: () => void rejoin(),
    });
    channelRef.current = channel;
    channel.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handleEvent]);

  /** After a server restart: take the stream back and offer video to whoever is still here. */
  const rejoin = async () => {
    const current = streamRef.current;
    if (!current) return;
    try {
      const joined = await joinStream(current.id);
      hostRef.current?.closeAll();
      setViewers(new Map());
      for (const viewer of joined.viewerList ?? []) offerTo(viewer);
      listen(joined);
    } catch (err) {
      const code = errorCode(err);
      if (code === 'LIVE_ENDED' || code === 'LIVE_NOT_FOUND') {
        stopEverything();
        setPhase('ended');
      } else {
        setTimeout(() => void rejoin(), 3000);
      }
    }
  };

  const goLive = async () => {
    const media = mediaRef.current;
    if (!media || phase !== 'preview') return;
    setPhase('starting');
    try {
      const joined = await startStream(title.trim());
      streamRef.current = joined;
      setInfo(joined);
      hostRef.current = new P2PHost(
        media,
        joined.iceServers,
        (to, session, kind, sdp) => sendSignal(joined.id, to, session, kind, sdp),
        setViewerState,
      );
      listen(joined);
      setPhase('live');
      hapticSuccess();
      const wake = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLockSentinelLike> } }).wakeLock;
      wake?.request('screen').then((lock) => (wakeRef.current = lock)).catch(() => undefined);
    } catch {
      setPhase('preview');
      void showAlert('Не удалось начать эфир. Попробуйте ещё раз.');
    }
  };

  const finish = async (ask: boolean) => {
    if (ask && !(await showConfirm('Завершить эфир?'))) return;
    const current = streamRef.current;
    stopEverything();
    setPhase('ended');
    if (current) await endStream(current.id).catch(() => undefined);
  };

  // Leaving the page ends the stream
  useEffect(() => {
    return () => {
      const current = streamRef.current;
      stopEverything();
      if (current) void endStream(current.id).catch(() => undefined);
    };
  }, [stopEverything]);

  const switchCamera = async () => {
    const media = mediaRef.current;
    if (!media) return;
    hapticTap();
    const next = facing === 'user' ? 'environment' : 'user';
    media.getVideoTracks().forEach((t) => t.stop());
    try {
      const track = await openVideoOnly(next);
      if (hostRef.current) {
        await hostRef.current.replaceVideoTrack(track);
      } else {
        media.getVideoTracks().forEach((t) => media.removeTrack(t));
        media.addTrack(track);
      }
      attachPreview(media);
      setFacing(next);
    } catch {
      void showAlert('Не удалось переключить камеру.');
      try {
        const track = await openVideoOnly(facing);
        if (hostRef.current) await hostRef.current.replaceVideoTrack(track);
        else {
          media.getVideoTracks().forEach((t) => media.removeTrack(t));
          media.addTrack(track);
        }
        attachPreview(media);
      } catch {
        /* the stream goes on with sound only */
      }
    }
  };

  const toggleMic = () => {
    const next = !micOn;
    mediaRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicOn(next);
  };

  const kick = async (viewer: ViewerRow) => {
    const current = streamRef.current;
    if (!current) return;
    if (!(await showConfirm(`Удалить ${viewer.displayName} из эфира? Вернуться в этот эфир он(а) не сможет.`))) return;
    await removeViewer(current.id, viewer.userId).catch(() => undefined);
    dropViewer(viewer.userId);
  };

  const send = async (text: string) => {
    const current = streamRef.current;
    if (!current) return false;
    try {
      await sendChat(current.id, text);
      return true;
    } catch {
      return false;
    }
  };

  useNativeBack(phase === 'live' ? () => void finish(true) : () => navigate(-1));

  const viewerRows = [...viewers.values()];
  const failed = viewerRows.filter((v) => v.state === 'failed').length;

  return (
    <div className="fixed inset-0 bg-black text-white overflow-hidden">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`absolute inset-0 w-full h-full object-cover ${facing === 'user' ? '-scale-x-100' : ''} ${phase === 'ended' ? 'opacity-30' : ''}`}
      />
      <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/60 to-transparent pointer-events-none" />
      <div className="absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-black/70 to-transparent pointer-events-none" />

      {/* Top bar */}
      <div className="absolute safe-top-4 left-4 right-4 z-30 flex items-center justify-between">
        {phase === 'live' && info ? (
          <div className="flex items-center space-x-2">
            <span className="px-2.5 py-1 rounded-md bg-red-600 text-xs font-bold tracking-wide">LIVE</span>
            <span className="text-sm font-semibold tabular-nums">{liveDuration(info.startedAt, now)}</span>
            <button
              onClick={() => setShowViewers(true)}
              className="flex items-center space-x-1 px-2.5 py-1 rounded-md bg-black/40 text-sm"
            >
              <Eye size={15} />
              <span className="tabular-nums">{viewerRows.length}/{info.maxViewers}</span>
            </button>
          </div>
        ) : (
          <span className="font-bold text-lg drop-shadow">Прямой эфир</span>
        )}
        <button
          onClick={() => (phase === 'live' ? void finish(true) : navigate(-1))}
          className="w-10 h-10 rounded-full bg-black/40 flex items-center justify-center"
          aria-label="Закрыть"
        >
          <X size={20} />
        </button>
      </div>

      {/* Side controls */}
      {phase !== 'ended' && !cameraError && (
        <div className="absolute right-4 top-1/3 z-30 flex flex-col space-y-3">
          <button onClick={() => void switchCamera()} className="w-11 h-11 rounded-full bg-black/40 flex items-center justify-center" aria-label="Сменить камеру">
            <RefreshCw size={20} />
          </button>
          <button onClick={toggleMic} className={`w-11 h-11 rounded-full flex items-center justify-center ${micOn ? 'bg-black/40' : 'bg-red-600'}`} aria-label="Микрофон">
            {micOn ? <Mic size={20} /> : <MicOff size={20} />}
          </button>
          {phase === 'live' && (
            <button onClick={() => setShowViewers(true)} className="w-11 h-11 rounded-full bg-black/40 flex items-center justify-center" aria-label="Зрители">
              <Users size={20} />
            </button>
          )}
        </div>
      )}

      {cameraError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-8 text-center space-y-4">
          <Camera size={40} className="text-white/70" />
          <p className="text-sm text-white/80 leading-relaxed">{cameraError}</p>
          <button onClick={() => navigate(-1)} className="px-5 py-2.5 rounded-full bg-white text-black text-sm font-semibold">
            Назад
          </button>
        </div>
      )}

      {/* Start form */}
      {(phase === 'preview' || phase === 'starting') && !cameraError && (
        <div className="absolute inset-x-0 bottom-0 z-30 p-4 safe-footer space-y-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value.slice(0, 100))}
            placeholder="Название эфира (необязательно)"
            className="w-full bg-black/40 backdrop-blur text-white placeholder-white/60 rounded-2xl px-4 py-3 text-sm outline-none border border-white/15"
          />
          <p className="text-[11px] text-white/60 text-center leading-snug">
            Видео идёт напрямую с вашего телефона, поэтому в эфире помещается до {info?.maxViewers ?? 8} зрителей.
          </p>
          <button
            onClick={() => void goLive()}
            disabled={phase === 'starting' || !mediaRef.current}
            className="w-full py-3.5 rounded-2xl bg-red-600 font-bold flex items-center justify-center space-x-2 active:scale-[0.98] disabled:opacity-60"
          >
            <Radio size={18} />
            <span>{phase === 'starting' ? 'Запуск…' : 'Начать эфир'}</span>
          </button>
        </div>
      )}

      {phase === 'live' && (
        <>
          <FloatingReactions items={reactions.items} />
          <div className="absolute inset-x-0 bottom-0 z-30 p-4 safe-footer space-y-3">
            {failed > 0 && (
              <p className="text-[11px] text-amber-200 bg-black/40 rounded-xl px-3 py-2">
                {failed === 1 ? 'К одному зрителю' : `К ${failed} зрителям`} не удалось подключиться напрямую: их сеть блокирует соединение.
              </p>
            )}
            <LiveChatList messages={messages} />
            <div className="flex items-end space-x-2">
              <div className="flex-1">
                <LiveComposer onSend={send} />
              </div>
              <button
                onClick={() => void finish(true)}
                className="h-10 px-4 rounded-full bg-red-600 text-sm font-bold"
              >
                Завершить
              </button>
            </div>
          </div>
        </>
      )}

      {phase === 'ended' && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-8 text-center space-y-3">
          <Radio size={40} className="text-white/70" />
          <h2 className="text-xl font-bold">Эфир завершён</h2>
          <p className="text-sm text-white/70">Зрителей одновременно: до {peak}</p>
          <button onClick={() => navigate('/live', { replace: true })} className="mt-2 px-5 py-2.5 rounded-full bg-white text-black text-sm font-semibold">
            Готово
          </button>
        </div>
      )}

      {showViewers && (
        <div className="absolute inset-0 z-40 bg-black/60 flex items-end" onClick={() => setShowViewers(false)}>
          <div
            className="w-full bg-tg-bg text-tg-text rounded-t-3xl p-5 safe-footer max-h-[70vh] overflow-y-auto animate-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold">Зрители · {viewerRows.length}</h3>
              <button onClick={() => setShowViewers(false)} className="text-tg-hint" aria-label="Закрыть">
                <X size={20} />
              </button>
            </div>
            {viewerRows.length === 0 && <p className="text-sm text-tg-hint">Пока никого. Зрители увидят ваш эфир на карте и в поиске.</p>}
            <div className="space-y-3">
              {viewerRows.map((v) => (
                <div key={v.userId} className="flex items-center space-x-3">
                  {v.avatarUrl ? (
                    <img src={v.avatarUrl} alt="" className="w-10 h-10 rounded-full object-cover" />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-tg-secondary-bg flex items-center justify-center font-bold">
                      {v.displayName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">{v.displayName}</p>
                    <p className={`text-xs ${v.state === 'failed' ? 'text-tg-destructive' : 'text-tg-hint'}`}>
                      {v.state === 'connected' ? 'Смотрит' : v.state === 'failed' ? 'Не удалось подключиться' : 'Подключается…'}
                    </p>
                  </div>
                  <button onClick={() => void kick(v)} className="p-2 text-tg-destructive" aria-label="Удалить из эфира">
                    <UserX size={18} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
