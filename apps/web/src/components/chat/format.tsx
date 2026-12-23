import type { ReactNode } from 'react';
import { useState } from 'react';
import { openExternalLink } from '../../telegram.js';
import { withEmoji } from './Emoji.js';

/*
 * Message markup, Telegram-style:
 *   **bold**  __italic__  ~~strike~~  ||spoiler||  `code`  ```code block```
 * Links (http, https, t.me) become clickable. Everything is rendered as React
 * elements, never as HTML, so a message can't inject markup or scripts.
 */

type Rule = { open: string; close: string; render: (children: ReactNode, key: string) => ReactNode };

const INLINE_RULES: Rule[] = [
  { open: '**', close: '**', render: (c, k) => <strong key={k}>{c}</strong> },
  { open: '__', close: '__', render: (c, k) => <em key={k}>{c}</em> },
  { open: '~~', close: '~~', render: (c, k) => <s key={k}>{c}</s> },
  { open: '||', close: '||', render: (c, k) => <Spoiler key={k}>{c}</Spoiler> },
];

const LINK_RE = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]|\bt\.me\/[A-Za-z0-9_/+-]+)/g;

function Spoiler({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <span
      onClick={(e) => {
        e.stopPropagation();
        setShown(true);
      }}
      className={shown ? '' : 'spoiler'}
    >
      {children}
    </span>
  );
}

function renderLinks(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK_RE)) {
    const index = match.index ?? 0;
    if (index > last) out.push(...withEmoji(text.slice(last, index), `${keyBase}-x${index}`));
    const raw = match[0];
    const href = raw.startsWith('http') ? raw : `https://${raw}`;
    out.push(
      <a
        key={`${keyBase}-l${index}`}
        href={href}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openExternalLink(href);
        }}
        className="underline break-all"
        rel="noopener noreferrer nofollow"
        target="_blank"
      >
        {raw}
      </a>
    );
    last = index + raw.length;
  }
  if (last < text.length) out.push(...withEmoji(text.slice(last), `${keyBase}-x${last}`));
  return out;
}

function renderInline(text: string, keyBase: string, depth = 0): ReactNode[] {
  if (depth > 4) return renderLinks(text, keyBase);
  const out: ReactNode[] = [];
  let buffer = '';
  let i = 0;
  let n = 0;

  const flush = () => {
    if (buffer) out.push(...renderLinks(buffer, `${keyBase}-t${n++}`));
    buffer = '';
  };

  while (i < text.length) {
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i + 1) {
        flush();
        out.push(
          <code key={`${keyBase}-c${n++}`} className="msg-code">
            {text.slice(i + 1, end)}
          </code>
        );
        i = end + 1;
        continue;
      }
    }
    const rule = INLINE_RULES.find((r) => text.startsWith(r.open, i));
    if (rule) {
      const end = text.indexOf(rule.close, i + rule.open.length);
      if (end > i + rule.open.length) {
        flush();
        const inner = text.slice(i + rule.open.length, end);
        const key = `${keyBase}-r${n++}`;
        out.push(rule.render(renderInline(inner, key, depth + 1), key));
        i = end + rule.close.length;
        continue;
      }
    }
    buffer += text[i];
    i += 1;
  }
  flush();
  return out;
}

export function renderMessageText(text: string): ReactNode[] {
  const parts = text.split('```');
  // An unmatched fence is shown as typed
  if (parts.length % 2 === 0) return renderInline(text, 'm');
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <pre key={`b${index}`} className="msg-pre">
        {part.replace(/^\n/, '').replace(/\n$/, '')}
      </pre>
    ) : (
      <span key={`s${index}`}>{renderInline(part, `p${index}`)}</span>
    )
  );
}

/** Text without markup, for previews and quotes. */
export function plainText(text: string): string {
  return text.replace(/```/g, '').replace(/\*\*|__|~~|\|\||`/g, '');
}

const EMOJI_ONLY_RE = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f|\s)+$/u;

/** A few emoji with no text are shown large, as in Telegram. */
export function isBigEmoji(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || !EMOJI_ONLY_RE.test(trimmed) || /[0-9#*]/.test(trimmed)) return false;
  const pictographs = trimmed.match(/\p{Extended_Pictographic}/gu) ?? [];
  return pictographs.length > 0 && pictographs.length <= 3;
}
