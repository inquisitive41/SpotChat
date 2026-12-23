import { useEffect, useState } from 'react';
import { hapticSelection } from '../../telegram.js';
import Emoji from './Emoji.js';

type Group = { name: string; icon: string; list: string[] };

const RECENT_KEY = 'spotchat:recent-emoji';
const RECENT_MAX = 24;

function readRecent(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(value) ? value.filter((e) => typeof e === 'string').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export default function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [active, setActive] = useState(recent.length ? -1 : 0);

  useEffect(() => {
    let alive = true;
    import('./emojiData.js').then((module) => {
      if (alive) setGroups(module.default);
    });
    return () => {
      alive = false;
    };
  }, []);

  const pick = (emoji: string) => {
    hapticSelection();
    onPick(emoji);
    const next = [emoji, ...recent.filter((e) => e !== emoji)].slice(0, RECENT_MAX);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* storage may be full or disabled */
    }
  };

  const list = active === -1 ? recent : groups?.[active]?.list ?? [];

  return (
    <div className="border-t border-tg-secondary-bg bg-tg-bg">
      <div className="flex overflow-x-auto px-2 pt-2 space-x-1 no-scrollbar">
        {recent.length > 0 && (
          <button
            type="button"
            onClick={() => setActive(-1)}
            className={`px-2.5 py-1 rounded-lg text-lg ${active === -1 ? 'bg-tg-secondary-bg' : ''}`}
            title="Недавние"
          >
            🕘
          </button>
        )}
        {groups?.map((group, index) => (
          <button
            key={group.name}
            type="button"
            onClick={() => setActive(index)}
            className={`px-2.5 py-1 rounded-lg text-lg ${active === index ? 'bg-tg-secondary-bg' : ''}`}
            title={group.name}
          >
            <Emoji char={group.icon} />
          </button>
        ))}
      </div>
      <div className="grid grid-cols-8 gap-1 p-2 h-52 overflow-y-auto content-start">
        {!groups && active !== -1 ? (
          <div className="col-span-8 flex justify-center py-10">
            <div className="w-5 h-5 border-2 border-tg-accent border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          list.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => pick(emoji)}
              className="text-2xl h-10 rounded-lg active:bg-tg-secondary-bg active:scale-90 transition-transform"
            >
              <Emoji char={emoji} />
            </button>
          ))
        )}
      </div>
    </div>
  );
}
