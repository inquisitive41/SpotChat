import { useState } from 'react';
import type { ReactNode } from 'react';
import { EMOJI_FILES } from './emojiIndex.js';

/*
 * Emoji are stored and sent as plain Unicode. On screen, Apple devices keep their own
 * system emoji; everywhere else we draw Microsoft Fluent Emoji 3D (MIT), which look
 * much closer to them than most Android and Windows fonts. Emoji without an image
 * here, or whose image fails to load, show as the device's font.
 */

const APPLE = /iPhone|iPad|iPod|Macintosh|Mac OS X/i.test(typeof navigator === 'undefined' ? '' : navigator.userAgent);

export const EMOJI_RE =
  /(?:[\u{1F1E6}-\u{1F1FF}]{2})|(?:[#*0-9]\uFE0F?\u20E3)|(?:[\u2600-\u27BF\u{1F000}-\u{1FAFF}](?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?(?:\u200D[\u2600-\u27BF\u{1F000}-\u{1FAFF}](?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?)*)/gu;

export function emojiFile(emoji: string): string | null {
  if (APPLE) return null;
  const points = Array.from(emoji, (ch) => ch.codePointAt(0)!.toString(16));
  const stripped = points.filter((p) => p !== 'fe0f');
  const names = [points.join('-'), stripped.join('-'), stripped.length === 1 ? `${stripped[0]}-fe0f` : ''];
  const name = names.find((n) => n && EMOJI_FILES.has(n));
  return name ? `/emoji/${name}.webp` : null;
}

export default function Emoji({ char, className = '' }: { char: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : emojiFile(char);
  if (!src) return <span className={className}>{char}</span>;
  return (
    <img
      src={src}
      alt={char}
      draggable={false}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`inline-block align-[-0.2em] w-[1.25em] h-[1.25em] select-none ${className}`}
    />
  );
}

/** Replaces emoji in plain text with images; the rest stays text. */
export function withEmoji(text: string, keyBase: string): ReactNode[] {
  if (APPLE) return [text];
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(EMOJI_RE)) {
    const index = match.index ?? 0;
    if (index > last) out.push(text.slice(last, index));
    out.push(<Emoji key={`${keyBase}-e${index}`} char={match[0]} />);
    last = index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
