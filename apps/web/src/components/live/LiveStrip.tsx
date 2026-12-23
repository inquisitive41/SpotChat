import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Radio } from 'lucide-react';
import { listStreams, LiveStreamInfo } from './api.js';
import { useAuthStore } from '../../store/auth.store.js';

const REFRESH_MS = 20_000;

/** Streams live right now, refreshed while the page is open and visible. */
export function useLiveStreams(): LiveStreamInfo[] {
  const [streams, setStreams] = useState<LiveStreamInfo[]>([]);
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (document.visibilityState === 'hidden') return;
      listStreams()
        .then((list) => {
          if (!cancelled) setStreams(list);
        })
        .catch(() => undefined);
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);
  return streams;
}

export function LiveAvatar({ stream, size = 56 }: { stream: LiveStreamInfo; size?: number }) {
  return (
    <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
      <div className="w-full h-full rounded-full p-[2.5px] bg-gradient-to-tr from-red-600 via-pink-500 to-amber-400">
        <div className="w-full h-full rounded-full overflow-hidden bg-tg-secondary-bg border-2 border-tg-bg flex items-center justify-center font-bold text-tg-hint">
          {stream.host.avatarUrl ? (
            <img src={stream.host.avatarUrl} alt="" className="w-full h-full object-cover" />
          ) : (
            stream.host.displayName.slice(0, 1).toUpperCase()
          )}
        </div>
      </div>
      <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1.5 rounded bg-red-600 text-white text-[9px] font-bold leading-4 border border-tg-bg">
        LIVE
      </span>
    </div>
  );
}

/** A row of live streams with a "go live" button first, for the top of Discover. */
export default function LiveStrip() {
  const navigate = useNavigate();
  const streams = useLiveStreams();
  const myId = useAuthStore((s) => s.user?.id);
  const mine = streams.find((s) => s.host.id === myId);
  const others = streams.filter((s) => s.host.id !== myId);

  return (
    <div className="flex space-x-4 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
      <button onClick={() => navigate('/live/host')} className="flex flex-col items-center space-y-1.5 w-16 flex-shrink-0">
        <div className="w-14 h-14 rounded-full border-2 border-dashed border-red-500/70 flex items-center justify-center text-red-500">
          {mine ? <Radio size={22} /> : <Plus size={24} />}
        </div>
        <span className="text-[11px] font-medium text-tg-hint">Ваш эфир</span>
      </button>
      {others.map((stream) => (
        <button
          key={stream.id}
          onClick={() => navigate(`/live/${stream.id}`)}
          className="flex flex-col items-center space-y-1.5 w-16 flex-shrink-0"
        >
          <LiveAvatar stream={stream} />
          <span className="text-[11px] font-medium truncate w-full text-center">{stream.host.displayName}</span>
        </button>
      ))}
      {others.length === 0 && (
        <button onClick={() => navigate('/live')} className="flex-1 min-w-[10rem] text-left self-center text-xs text-tg-hint leading-snug">
          Сейчас никто не в эфире. Начните первым!
        </button>
      )}
    </div>
  );
}

/** A small button on the map that shows how many people are live. */
export function LiveMapButton() {
  const navigate = useNavigate();
  const streams = useLiveStreams();
  const myId = useAuthStore((s) => s.user?.id);
  const count = streams.filter((s) => s.host.id !== myId).length;
  return (
    <button
      onClick={() => navigate('/live')}
      className="flex items-center space-x-1.5 pl-2.5 pr-3 py-2 rounded-full bg-tg-bg shadow-lg border border-tg-secondary-bg text-sm font-semibold active:scale-95"
    >
      <span className={`w-2.5 h-2.5 rounded-full ${count > 0 ? 'bg-red-600 animate-pulse' : 'bg-tg-hint/50'}`} />
      <span>{count > 0 ? `Эфиры · ${count}` : 'Эфир'}</span>
    </button>
  );
}
