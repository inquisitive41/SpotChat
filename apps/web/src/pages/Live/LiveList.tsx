import { useNavigate } from 'react-router-dom';
import { Eye, Radio } from 'lucide-react';
import BackButton from '../../components/navigation/BackButton.js';
import { LiveAvatar, useLiveStreams } from '../../components/live/LiveStrip.js';
import { useAuthStore } from '../../store/auth.store.js';

export default function LiveList() {
  const navigate = useNavigate();
  const streams = useLiveStreams();
  const myId = useAuthStore((s) => s.user?.id);
  const others = streams.filter((s) => s.host.id !== myId);

  return (
    <div className="min-h-screen flex flex-col bg-tg-bg text-tg-text">
      <div className="sticky top-0 bg-tg-bg z-10 px-4 pb-3.5 safe-header border-b border-tg-secondary-bg flex items-center max-w-md mx-auto w-full">
        <BackButton />
        <Radio className="text-red-600 mr-2" size={22} />
        <h1 className="font-bold text-lg">Прямые эфиры</h1>
      </div>

      <div className="flex-1 max-w-md mx-auto w-full px-4 py-5 space-y-4 safe-footer">
        <button
          onClick={() => navigate('/live/host')}
          className="w-full py-3.5 rounded-2xl bg-red-600 text-white font-bold flex items-center justify-center space-x-2 active:scale-[0.98]"
        >
          <Radio size={18} />
          <span>Начать свой эфир</span>
        </button>

        {others.length === 0 ? (
          <div className="text-center py-12 space-y-2">
            <p className="font-semibold">Сейчас никто не в эфире</p>
            <p className="text-sm text-tg-hint">Начните первым: люди рядом увидят ваш эфир на карте и в поиске.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {others.map((stream) => (
              <button
                key={stream.id}
                onClick={() => navigate(`/live/${stream.id}`)}
                className="w-full flex items-center space-x-3.5 p-3.5 rounded-2xl border border-tg-secondary-bg text-left active:bg-tg-secondary-bg/60"
              >
                <LiveAvatar stream={stream} size={52} />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate">{stream.host.displayName}</p>
                  <p className="text-sm text-tg-hint truncate">{stream.title || 'Прямой эфир'}</p>
                </div>
                <div className="flex flex-col items-end space-y-1 flex-shrink-0">
                  <span className="flex items-center space-x-1 text-xs text-tg-hint">
                    <Eye size={13} />
                    <span>{stream.viewers}/{stream.maxViewers}</span>
                  </span>
                  {stream.isFull && <span className="text-[11px] font-semibold text-amber-600">Заполнен</span>}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
