import { useRef, useState } from 'react';
import type { MouseEvent, TouchEvent } from 'react';
import { Check, CheckCheck, Clock, FileText, Download, Pause, Play, AlertCircle, Ban } from 'lucide-react';
import type { ChatMessage } from './api.js';
import { formatBytes, formatDuration, messagePreview } from './api.js';
import { isBigEmoji, plainText, renderMessageText } from './format.js';
import { downloadFile } from '../../telegram.js';
import Emoji, { withEmoji } from './Emoji.js';

interface Props {
  message: ChatMessage;
  isOutgoing: boolean;
  senderName: string;
  replyName: string;
  highlighted: boolean;
  onMenu: (message: ChatMessage) => void;
  onOpenImage: (url: string) => void;
  onJumpTo: (id: number) => void;
  onToggleReaction: (message: ChatMessage, emoji: string) => void;
  onRetry: (message: ChatMessage) => void;
}

function Ticks({ message }: { message: ChatMessage }) {
  if (message.failed) return <AlertCircle size={13} className="text-tg-destructive" />;
  if (message.pending) return <Clock size={12} />;
  if (message.readAt) return <CheckCheck size={14} className="text-sky-300" />;
  if (message.deliveredAt) return <CheckCheck size={14} />;
  return <Check size={14} />;
}

function VoicePlayer({ url, duration, isOutgoing }: { url: string; duration: number; isOutgoing: boolean }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);

  const toggle = (e: MouseEvent) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      document.querySelectorAll('audio').forEach((other) => other !== audio && other.pause());
      audio.play().catch((err) => console.warn('Playback failed:', err));
    } else audio.pause();
  };

  return (
    <div className="flex items-center space-x-3 min-w-[180px] py-1">
      <button
        type="button"
        onClick={toggle}
        className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
          isOutgoing ? 'bg-tg-button-text/20' : 'bg-tg-button text-tg-button-text'
        }`}
      >
        {playing ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
      </button>
      <div className="flex-1">
        <div className={`h-1.5 rounded-full ${isOutgoing ? 'bg-tg-button-text/30' : 'bg-tg-hint/30'}`}>
          <div
            className={`h-1.5 rounded-full ${isOutgoing ? 'bg-tg-button-text' : 'bg-tg-button'}`}
            style={{ width: `${progress * 100}%` }}
          />
        </div>
        <span className="text-[11px] opacity-75">
          {formatDuration(playing || progress ? (audioRef.current?.currentTime ?? 0) : duration)}
        </span>
      </div>
      <audio
        ref={audioRef}
        src={url}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
        }}
        onTimeUpdate={(e) => {
          const audio = e.currentTarget;
          const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration;
          setProgress(total ? Math.min(1, audio.currentTime / total) : 0);
        }}
      />
    </div>
  );
}

export default function MessageBubble({
  message,
  isOutgoing,
  senderName,
  replyName,
  highlighted,
  onMenu,
  onOpenImage,
  onJumpTo,
  onToggleReaction,
  onRetry,
}: Props) {
  const pressTimer = useRef<number | null>(null);
  const time = new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const deleted = !!message.deletedAt;
  const attachment = message.attachment;

  const startPress = (e: TouchEvent) => {
    if ((e.target as HTMLElement).closest('a,button,audio')) return;
    pressTimer.current = window.setTimeout(() => onMenu(message), 450);
  };
  const cancelPress = () => {
    if (pressTimer.current) window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };

  if (message.type === 'reaction' && !deleted) {
    return (
      <div className="flex justify-center my-2">
        <div className="flex flex-col items-center px-4 py-2 rounded-2xl bg-tg-secondary-bg/60 text-tg-hint text-xs">
          <span className="text-4xl animate-bounce-once"><Emoji char={message.content} /></span>
          <span className="mt-1">
            {isOutgoing ? 'Вы отправили реакцию с карты' : `${senderName} отправил(а) вам реакцию с карты`} · {time}
          </span>
        </div>
      </div>
    );
  }

  const bigEmoji = message.type === 'text' && !deleted && !message.replyTo && isBigEmoji(message.content);
  const bubbleColor = isOutgoing ? 'bg-tg-button text-tg-button-text' : 'bg-tg-secondary-bg text-tg-text';
  const metaColor = isOutgoing ? 'text-tg-button-text/75' : 'text-tg-hint';

  const meta = (
    <span className={`inline-flex items-center space-x-1 text-[10px] whitespace-nowrap ${bigEmoji ? 'text-tg-hint' : metaColor}`}>
      {message.editedAt && !deleted && <span>изменено</span>}
      <span>{time}</span>
      {isOutgoing && !deleted && <Ticks message={message} />}
    </span>
  );

  return (
    <div
      id={`msg-${message.id}`}
      className={`flex ${isOutgoing ? 'justify-end' : 'justify-start'} transition-colors rounded-xl ${
        highlighted ? 'bg-tg-accent/15' : ''
      }`}
    >
      <div className={`max-w-[80%] flex flex-col ${isOutgoing ? 'items-end' : 'items-start'}`}>
        <div
          onContextMenu={(e) => {
            e.preventDefault();
            onMenu(message);
          }}
          onTouchStart={startPress}
          onTouchEnd={cancelPress}
          onTouchMove={cancelPress}
          onClick={() => message.failed && onRetry(message)}
          className={`select-none relative text-sm break-words ${
            bigEmoji
              ? ''
              : `${bubbleColor} shadow-sm rounded-2xl ${isOutgoing ? 'rounded-br-md' : 'rounded-bl-md'} ${
                  message.type === 'image' && !deleted ? 'p-1' : 'px-3 py-2'
                }`
          } ${message.pending ? 'opacity-70' : ''}`}
        >
          {message.replyTo && !deleted && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onJumpTo(message.replyTo!.id);
              }}
              className={`block w-full text-left border-l-2 pl-2 mb-1.5 text-xs rounded-sm ${
                isOutgoing ? 'border-tg-button-text/70' : 'border-tg-accent'
              } ${message.type === 'image' ? 'mx-2 mt-1' : ''}`}
            >
              <span className={`block font-semibold ${isOutgoing ? '' : 'text-tg-accent'}`}>{replyName}</span>
              <span className="block truncate opacity-80">{plainText(messagePreview(message.replyTo))}</span>
            </button>
          )}

          {deleted ? (
            <span className="flex items-center space-x-1.5 italic opacity-70 text-xs">
              <Ban size={13} />
              <span>Сообщение удалено</span>
              {meta}
            </span>
          ) : (
            <>
              {message.type === 'image' && attachment && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenImage(attachment.url);
                  }}
                  className="block overflow-hidden rounded-xl bg-black/5"
                  style={{
                    aspectRatio:
                      attachment.width && attachment.height
                        ? `${Math.max(0.5, Math.min(2, attachment.width / attachment.height))}`
                        : undefined,
                    width: 'min(260px, 68vw)',
                  }}
                >
                  <img
                    src={attachment.thumbUrl || attachment.url}
                    alt="Фото"
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </button>
              )}

              {message.type === 'file' && attachment && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    downloadFile(attachment.url, attachment.name || 'file');
                  }}
                  className="flex items-center space-x-3 text-left py-1 min-w-[180px]"
                >
                  <span
                    className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
                      isOutgoing ? 'bg-tg-button-text/20' : 'bg-tg-button text-tg-button-text'
                    }`}
                  >
                    <FileText size={18} />
                  </span>
                  <span className="flex-1 overflow-hidden">
                    <span className="block font-semibold truncate">{attachment.name || 'Файл'}</span>
                    <span className="flex items-center space-x-1 text-[11px] opacity-75">
                      <Download size={11} />
                      <span>{formatBytes(attachment.size)}</span>
                    </span>
                  </span>
                </button>
              )}

              {message.type === 'voice' && attachment && (
                <VoicePlayer url={attachment.url} duration={attachment.duration || 0} isOutgoing={isOutgoing} />
              )}

              {message.content && (
                <span
                  className={`whitespace-pre-wrap ${bigEmoji ? 'text-5xl leading-tight' : ''} ${
                    message.type === 'image' ? 'block px-2 pt-1.5' : ''
                  }`}
                >
                  {bigEmoji ? withEmoji(message.content, 'big') : renderMessageText(message.content)}
                </span>
              )}

              <span
                className={`flex justify-end ${message.type === 'image' && !message.content ? 'absolute bottom-2 right-3 px-1.5 py-0.5 rounded-full bg-black/40 [&_*]:!text-white' : 'mt-0.5 -mb-0.5'} ${
                  message.type === 'image' && message.content ? 'px-2 pb-1' : ''
                }`}
              >
                {meta}
              </span>
            </>
          )}
          {message.failed && (
            <span className="block text-[10px] text-tg-destructive mt-1">Не отправлено. Нажмите, чтобы повторить</span>
          )}
        </div>

        {message.reactions.length > 0 && !deleted && (
          <div className={`flex flex-wrap gap-1 mt-1 ${isOutgoing ? 'justify-end' : 'justify-start'}`}>
            {message.reactions.map((r) => (
              <button
                key={r.emoji}
                type="button"
                onClick={() => onToggleReaction(message, r.emoji)}
                className={`px-2 py-0.5 rounded-full text-xs flex items-center space-x-1 border active:scale-95 transition-transform ${
                  r.mine ? 'bg-tg-button/15 border-tg-button text-tg-text' : 'bg-tg-secondary-bg border-transparent'
                }`}
              >
                <Emoji char={r.emoji} />
                {r.count > 1 && <span className="font-semibold">{r.count}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
