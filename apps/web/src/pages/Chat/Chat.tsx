import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, KeyboardEvent } from 'react';
import axios from 'axios';
import { useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDown,
  Bold,
  Code,
  Copy,
  CornerUpLeft,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Italic,
  Mic,
  Paperclip,
  Pencil,
  Send,
  Smile,
  Strikethrough,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { useAuthStore } from '../../store/auth.store.js';
import BackButton from '../../components/navigation/BackButton.js';
import { hapticSuccess, hapticTap, showAlert, showConfirm } from '../../telegram.js';
import MessageBubble from '../../components/chat/MessageBubble.js';
import EmojiPicker from '../../components/chat/EmojiPicker.js';
import Emoji from '../../components/chat/Emoji.js';
import { useVoiceRecorder } from '../../components/chat/useVoiceRecorder.js';
import type { VoiceResult } from '../../components/chat/useVoiceRecorder.js';
import { plainText } from '../../components/chat/format.js';
import {
  MAX_FILE_BYTES,
  MAX_MESSAGE_LENGTH,
  REACTIONS,
  compressImage,
  errorCode,
  formatDuration,
  messagePreview,
  normalizeMessage,
  normalizeMessages,
  uploadAttachment,
} from '../../components/chat/api.js';
import type { ChatMessage, UploadOptions } from '../../components/chat/api.js';

interface Recipient {
  id: number;
  displayName: string;
  avatarUrl: string | null;
  isOnline: boolean;
  lastSeenAt: string | null;
}

const POLL_MS = 2500;
const TYPING_SIGNAL_MS = 3000;
const EDIT_WINDOW_MS = 48 * 3600 * 1000;
const PAGE = 50;

const draftKey = (id: number) => `spotchat:draft:${id}`;

function readDraft(id: number): string {
  try {
    return localStorage.getItem(draftKey(id)) || '';
  } catch {
    return '';
  }
}

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (!incoming.length) return current;
  const byId = new Map<number, ChatMessage>();
  for (const m of current) if (m.id > 0) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  const pending = current.filter((m) => m.id < 0);
  return [...Array.from(byId.values()).sort((a, b) => a.id - b.id), ...pending];
}

function dayLabel(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Сегодня';
  if (date.toDateString() === yesterday.toDateString()) return 'Вчера';
  return date.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}),
  });
}

function lastSeenLabel(r: Recipient): string {
  if (r.isOnline) return 'в сети';
  if (!r.lastSeenAt) return 'был(а) недавно';
  const time = new Date(r.lastSeenAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const label = dayLabel(r.lastSeenAt);
  if (label === 'Сегодня') return `был(а) в ${time}`;
  if (label === 'Вчера') return `был(а) вчера в ${time}`;
  return `был(а) ${label}`;
}

let localCounter = 0;

export default function Chat() {
  const { id } = useParams<{ id: string }>();
  const conversationId = parseInt(id || '0', 10);
  const { user: currentUser } = useAuthStore();
  const myId = currentUser?.id;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [isBlocked, setIsBlocked] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isTyping, setIsTyping] = useState(false);

  const [text, setText] = useState(() => readDraft(conversationId));
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [menuFor, setMenuFor] = useState<ChatMessage | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showFormat, setShowFormat] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [uploads, setUploads] = useState<{ key: string; label: string; progress: number }[]>([]);
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [unseenBelow, setUnseenBelow] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cursorRef = useRef<string | null>(null);
  const lastTypingRef = useRef(0);
  const lastReadRef = useRef(0);
  const keepScrollRef = useRef<{ height: number; top: number } | null>(null);
  const stickToBottomRef = useRef(true);
  const lastIdRef = useRef(0);

  // ------------------------------------------------------------ loading

  const loadNewest = useCallback(async () => {
    const response = await axios.get(`/chats/${conversationId}/messages`, { params: { limit: PAGE } });
    cursorRef.current = response.data.cursor;
    setMessages((current) => [...normalizeMessages(response.data.data), ...current.filter((m) => m.id < 0)]);
    setHasMore(!!response.data.hasMore);
  }, [conversationId]);

  useEffect(() => {
    let alive = true;
    setIsLoading(true);
    setMessages([]);
    setError(null);
    stickToBottomRef.current = true;
    lastIdRef.current = 0;
    lastReadRef.current = 0;
    Promise.all([axios.get(`/chats/${conversationId}`), loadNewest()])
      .then(([details]) => {
        if (!alive) return;
        setRecipient(details.data.data.otherParticipant);
        setIsBlocked(!!details.data.data.isBlocked);
      })
      .catch((err) => {
        console.error('Failed to open chat:', err);
        if (alive) setError(err.response?.status === 403 ? 'Доступ к переписке ограничен.' : 'Не удалось загрузить сообщения.');
      })
      .finally(() => alive && setIsLoading(false));
    return () => {
      alive = false;
    };
  }, [conversationId, loadNewest]);

  // Changes since the last poll: new, edited, deleted, read and reacted messages
  useEffect(() => {
    if (isLoading || error) return;
    let alive = true;
    let busy = false;
    const poll = async () => {
      if (busy || document.hidden || !cursorRef.current) return;
      busy = true;
      try {
        const response = await axios.get(`/chats/${conversationId}/updates`, { params: { since: cursorRef.current } });
        if (!alive) return;
        const body = response.data;
        cursorRef.current = body.cursor;
        setIsTyping(body.isTyping);
        setRecipient((r) => (r ? { ...r, isOnline: body.otherIsOnline, lastSeenAt: body.otherLastSeenAt } : r));
        if (body.reset) await loadNewest();
        else setMessages((current) => mergeMessages(current, normalizeMessages(body.data)));
      } catch (err) {
        console.warn('Chat sync failed:', err);
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(poll, POLL_MS);
    const onVisible = () => !document.hidden && poll();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [conversationId, isLoading, error, loadNewest]);

  const loadOlder = async () => {
    const first = messages.find((m) => m.id > 0);
    if (!first || !hasMore || isLoadingOlder) return;
    setIsLoadingOlder(true);
    try {
      const response = await axios.get(`/chats/${conversationId}/messages`, { params: { before: first.id, limit: PAGE } });
      const el = scrollRef.current;
      if (el) keepScrollRef.current = { height: el.scrollHeight, top: el.scrollTop };
      setMessages((current) => mergeMessages(current, normalizeMessages(response.data.data)));
      setHasMore(!!response.data.hasMore);
    } catch (err) {
      console.warn('Failed to load history:', err);
    } finally {
      setIsLoadingOlder(false);
    }
  };

  // ------------------------------------------------------------ scrolling

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (keepScrollRef.current) {
      el.scrollTop = keepScrollRef.current.top + (el.scrollHeight - keepScrollRef.current.height);
      keepScrollRef.current = null;
      return;
    }
    const lastId = messages.reduce((max, m) => Math.max(max, m.id), 0);
    const newestIsNew = lastId > lastIdRef.current;
    lastIdRef.current = Math.max(lastIdRef.current, lastId);
    const newest = messages[messages.length - 1];
    if (stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    } else if (newestIsNew && newest && newest.senderId !== myId) {
      setUnseenBelow((n) => n + 1);
    }
  }, [messages, uploads.length, isTyping, myId]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stickToBottomRef.current = bottom;
    setAtBottom(bottom);
    if (bottom) setUnseenBelow(0);
    if (el.scrollTop < 120) loadOlder();
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setUnseenBelow(0);
  };

  const jumpTo = (messageId: number) => {
    const el = document.getElementById(`msg-${messageId}`);
    if (!el) {
      showAlert('Сообщение находится выше в истории. Прокрутите вверх, чтобы его найти.');
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlighted(messageId);
    window.setTimeout(() => setHighlighted(null), 1500);
  };

  // ------------------------------------------------------------ read receipts

  useEffect(() => {
    if (!atBottom || document.hidden || !myId) return;
    const upToId = messages.reduce((max, m) => (m.id > 0 && m.senderId !== myId && !m.readAt ? Math.max(max, m.id) : max), 0);
    if (!upToId || upToId <= lastReadRef.current) return;
    lastReadRef.current = upToId;
    axios.post(`/chats/${conversationId}/read`, { upToId }).catch((err) => {
      lastReadRef.current = 0;
      console.warn('Failed to mark as read:', err);
    });
  }, [messages, atBottom, conversationId, myId]);

  // ------------------------------------------------------------ composing

  useEffect(() => {
    if (editing) return;
    try {
      if (text) localStorage.setItem(draftKey(conversationId), text);
      else localStorage.removeItem(draftKey(conversationId));
    } catch {
      /* storage may be unavailable */
    }
  }, [text, editing, conversationId]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  const onTextChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    setText(e.target.value.slice(0, MAX_MESSAGE_LENGTH));
    const now = Date.now();
    if (!editing && now - lastTypingRef.current > TYPING_SIGNAL_MS) {
      lastTypingRef.current = now;
      axios.post(`/chats/${conversationId}/typing`).catch(() => undefined);
    }
  };

  const insertAtCursor = (value: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    setText((text.slice(0, start) + value + text.slice(end)).slice(0, MAX_MESSAGE_LENGTH));
    requestAnimationFrame(() => {
      if (!el) return;
      const position = start + value.length;
      el.setSelectionRange(position, position);
    });
  };

  const wrapSelection = (marker: string) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const selected = text.slice(start, end);
    setText((text.slice(0, start) + marker + selected + marker + text.slice(end)).slice(0, MAX_MESSAGE_LENGTH));
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      if (selected) el.setSelectionRange(start, end + marker.length * 2);
      else el.setSelectionRange(start + marker.length, start + marker.length);
    });
  };

  const replyPreview = (m: ChatMessage | null): ChatMessage['replyTo'] =>
    m ? { id: m.id, senderId: m.senderId, type: m.type, content: m.content, deleted: false, attachment: m.attachment } : null;

  const addPending = (partial: Partial<ChatMessage>): ChatMessage => {
    localCounter += 1;
    const message: ChatMessage = {
      id: -localCounter,
      localId: `local-${localCounter}`,
      senderId: myId ?? 0,
      type: 'text',
      content: '',
      attachment: null,
      createdAt: new Date().toISOString(),
      updatedAt: null,
      editedAt: null,
      deletedAt: null,
      deliveredAt: null,
      readAt: null,
      replyTo: null,
      reactions: [],
      pending: true,
      ...partial,
    };
    stickToBottomRef.current = true;
    setMessages((current) => [...current, message]);
    return message;
  };

  const settlePending = (localId: string, real: ChatMessage | null) => {
    setMessages((current) =>
      real
        ? mergeMessages(current.filter((m) => m.localId !== localId), [real])
        : current.map((m) => (m.localId === localId ? { ...m, pending: false, failed: true } : m))
    );
  };

  const sendText = async (content: string, reply: ChatMessage['replyTo'], existing?: ChatMessage) => {
    const pending = existing ?? addPending({ content, replyTo: reply });
    if (existing) {
      setMessages((cur) => cur.map((m) => (m.localId === existing.localId ? { ...m, failed: false, pending: true } : m)));
    }
    try {
      const response = await axios.post(`/chats/${conversationId}/messages`, {
        content,
        replyToId: pending.replyTo?.id ?? undefined,
      });
      settlePending(pending.localId!, normalizeMessage(response.data.data));
    } catch (err: any) {
      console.error('Failed to send message:', err);
      settlePending(pending.localId!, null);
      if (err.response?.status === 403) {
        showAlert('Невозможно отправить сообщение: вы заблокированы или заблокировали этого пользователя.');
      }
    }
  };

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    const content = text;
    if (!content.trim()) return;
    hapticTap();

    if (editing) {
      const target = editing;
      setEditing(null);
      setText(readDraft(conversationId));
      try {
        const response = await axios.patch(`/chats/${conversationId}/messages/${target.id}`, { content });
        setMessages((current) => mergeMessages(current, [normalizeMessage(response.data.data)]));
      } catch (err) {
        console.error('Edit failed:', err);
        showAlert(
          errorCode(err) === 'EDIT_WINDOW_PASSED'
            ? 'Сообщение можно изменить только в течение 48 часов.'
            : 'Не удалось изменить сообщение.'
        );
      }
      return;
    }

    const reply = replyPreview(replyTo);
    setText('');
    setReplyTo(null);
    setShowEmoji(false);
    await sendText(content, reply);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends on computers; phones keep Enter for new lines
    const isTouch = window.matchMedia('(pointer: coarse)').matches;
    if (e.key === 'Enter' && !e.shiftKey && !isTouch) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const runUpload = async (label: string, blob: Blob, options: UploadOptions) => {
    const key = `u${Date.now()}-${Math.random()}`;
    setUploads((list) => [...list, { key, label, progress: 0 }]);
    stickToBottomRef.current = true;
    try {
      const message = await uploadAttachment(conversationId, blob, {
        ...options,
        onProgress: (p) => setUploads((list) => list.map((u) => (u.key === key ? { ...u, progress: p } : u))),
      });
      setMessages((current) => mergeMessages(current, [message]));
      hapticSuccess();
    } catch (err) {
      console.error('Upload failed:', err);
      const code = errorCode(err);
      const tooLarge = code === 'FILE_TOO_LARGE' || (err as { response?: { status?: number } })?.response?.status === 413;
      showAlert(
        code === 'UPLOAD_LIMIT'
          ? 'Достигнут дневной лимит загрузок. Попробуйте завтра.'
          : tooLarge
            ? 'Файл слишком большой.'
            : code === 'IMAGE_INVALID'
              ? 'Этот формат изображения не поддерживается.'
              : 'Не удалось отправить файл. Попробуйте ещё раз.'
      );
    } finally {
      setUploads((list) => list.filter((u) => u.key !== key));
    }
  };

  const takeCaption = () => {
    const caption = text.trim();
    const reply = replyTo;
    if (caption) setText('');
    setReplyTo(null);
    return { caption, replyToId: reply?.id };
  };

  const onPickPhotos = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 10);
    e.target.value = '';
    setShowAttach(false);
    if (!files.length) return;
    const { caption, replyToId } = takeCaption();
    for (const [index, file] of files.entries()) {
      let blob: Blob = file;
      try {
        blob = await compressImage(file);
      } catch {
        // The server decodes what the browser could not, or rejects it
      }
      await runUpload('Фото', blob, {
        kind: 'image',
        caption: index === 0 ? caption : undefined,
        replyToId: index === 0 ? replyToId : undefined,
      });
    }
  };

  const onPickFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setShowAttach(false);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      showAlert('Файл слишком большой. Максимум 10 МБ.');
      return;
    }
    const { caption, replyToId } = takeCaption();
    await runUpload(file.name, file, { kind: 'file', name: file.name, mime: file.type, caption, replyToId });
  };

  const replyRef = useRef<ChatMessage | null>(null);
  replyRef.current = replyTo;
  const onVoice = useCallback(
    (result: VoiceResult) => {
      const reply = replyRef.current;
      setReplyTo(null);
      runUpload('Голосовое', result.blob, {
        kind: 'voice',
        duration: result.duration,
        mime: result.blob.type,
        replyToId: reply?.id,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [conversationId]
  );
  const recorder = useVoiceRecorder(onVoice);

  const startRecording = async () => {
    hapticTap();
    try {
      await recorder.start();
    } catch (err) {
      console.warn('Microphone unavailable:', err);
      showAlert('Нет доступа к микрофону. Разрешите его в настройках Telegram или устройства.');
    }
  };

  // ------------------------------------------------------------ message actions

  const toggleReaction = async (message: ChatMessage, emoji: string) => {
    setMenuFor(null);
    if (message.id < 0 || isBlocked) return;
    hapticTap();
    try {
      const response = await axios.put(`/chats/${conversationId}/messages/${message.id}/reaction`, { emoji });
      setMessages((current) => mergeMessages(current, [normalizeMessage(response.data.data)]));
    } catch (err) {
      console.warn('Reaction failed:', err);
    }
  };

  const copyMessage = async (message: ChatMessage) => {
    setMenuFor(null);
    try {
      await navigator.clipboard.writeText(plainText(message.content));
      hapticSuccess();
    } catch {
      showAlert('Не удалось скопировать текст.');
    }
  };

  const deleteMessage = async (message: ChatMessage) => {
    setMenuFor(null);
    if (!(await showConfirm('Удалить сообщение у вас и у собеседника?'))) return;
    try {
      const response = await axios.delete(`/chats/${conversationId}/messages/${message.id}`);
      setMessages((current) => mergeMessages(current, [normalizeMessage(response.data.data)]));
    } catch (err) {
      console.error('Delete failed:', err);
      showAlert('Не удалось удалить сообщение.');
    }
  };

  const startEdit = (message: ChatMessage) => {
    setMenuFor(null);
    setReplyTo(null);
    setEditing(message);
    setText(message.content);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const startReply = (message: ChatMessage) => {
    setMenuFor(null);
    setEditing(null);
    setReplyTo(message);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const retry = (message: ChatMessage) => {
    if (message.type === 'text') sendText(message.content, message.replyTo, message);
  };

  // ------------------------------------------------------------ rendering

  const nameOf = (senderId: number) => (senderId === myId ? 'Вы' : recipient?.displayName || 'Собеседник');

  const rows = useMemo(() => {
    const out: ({ kind: 'day'; label: string; key: string } | { kind: 'msg'; message: ChatMessage })[] = [];
    let lastDay = '';
    for (const message of messages) {
      const day = new Date(message.createdAt).toDateString();
      if (day !== lastDay) {
        out.push({ kind: 'day', label: dayLabel(message.createdAt), key: `d-${day}` });
        lastDay = day;
      }
      out.push({ kind: 'msg', message });
    }
    return out;
  }, [messages]);

  const canEdit = (m: ChatMessage) =>
    m.senderId === myId &&
    m.id > 0 &&
    !m.deletedAt &&
    ['text', 'image', 'file'].includes(m.type) &&
    Date.now() - new Date(m.createdAt).getTime() < EDIT_WINDOW_MS;

  const statusLine = isTyping ? 'печатает…' : recipient ? lastSeenLabel(recipient) : '';
  const banner = editing || replyTo;

  return (
    <div className="h-[100dvh] flex flex-col bg-tg-bg text-tg-text">
      {/* Header */}
      <div className="bg-tg-bg border-b border-tg-secondary-bg px-4 pb-3 safe-header flex items-center max-w-md mx-auto w-full z-10">
        <BackButton />
        {recipient && (
          <div className="flex items-center space-x-3 overflow-hidden">
            <div className="relative w-10 h-10 flex-shrink-0">
              <div className="w-10 h-10 rounded-full bg-tg-secondary-bg overflow-hidden border border-tg-secondary-bg">
                {recipient.avatarUrl ? (
                  <img src={recipient.avatarUrl} alt="Аватар" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-tg-accent font-bold text-sm">
                    {recipient.displayName[0]}
                  </div>
                )}
              </div>
              {recipient.isOnline && (
                <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-green-500 border-2 border-tg-bg" />
              )}
            </div>
            <div className="overflow-hidden">
              <h3 className="font-bold text-sm leading-tight truncate">{recipient.displayName}</h3>
              <span className={`text-[11px] ${isTyping || recipient.isOnline ? 'text-tg-accent' : 'text-tg-hint'}`}>
                {statusLine}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Messages */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        onClick={() => setShowAttach(false)}
        className="flex-1 overflow-y-auto px-3 py-4 max-w-md mx-auto w-full"
      >
        {isLoading ? (
          <div className="flex items-center justify-center h-32">
            <div className="w-6 h-6 border-2 border-tg-accent border-t-transparent rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="flex items-center justify-center p-6 bg-tg-destructive/10 rounded-2xl space-x-2 text-tg-destructive text-xs">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        ) : messages.length === 0 && uploads.length === 0 ? (
          <div className="text-center py-20 text-xs text-tg-hint space-y-2">
            <div className="text-4xl">👋</div>
            <p>Напишите первое сообщение, чтобы начать диалог.</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {isLoadingOlder && (
              <div className="flex justify-center py-2">
                <div className="w-4 h-4 border-2 border-tg-accent border-t-transparent rounded-full animate-spin" />
              </div>
            )}
            {rows.map((row) =>
              row.kind === 'day' ? (
                <div key={row.key} className="flex justify-center py-2 sticky top-0 z-[1]">
                  <span className="text-[11px] px-3 py-1 rounded-full bg-tg-secondary-bg/90 text-tg-hint backdrop-blur">
                    {row.label}
                  </span>
                </div>
              ) : (
                <MessageBubble
                  key={row.message.localId ?? row.message.id}
                  message={row.message}
                  isOutgoing={row.message.senderId === myId}
                  senderName={nameOf(row.message.senderId)}
                  replyName={row.message.replyTo ? nameOf(row.message.replyTo.senderId) : ''}
                  highlighted={highlighted === row.message.id}
                  onMenu={(m) => {
                    if (m.id < 0 || m.type === 'reaction') return;
                    hapticTap();
                    setMenuFor(m);
                  }}
                  onOpenImage={setViewer}
                  onJumpTo={jumpTo}
                  onToggleReaction={toggleReaction}
                  onRetry={retry}
                />
              )
            )}
            {uploads.map((u) => (
              <div key={u.key} className="flex justify-end">
                <div className="px-3 py-2 rounded-2xl bg-tg-button/70 text-tg-button-text text-xs w-48">
                  <div className="flex justify-between mb-1 space-x-2">
                    <span className="truncate">{u.label}</span>
                    <span>{Math.round(u.progress * 100)}%</span>
                  </div>
                  <div className="h-1 rounded-full bg-tg-button-text/30">
                    <div className="h-1 rounded-full bg-tg-button-text" style={{ width: `${u.progress * 100}%` }} />
                  </div>
                </div>
              </div>
            ))}
            {isTyping && (
              <div className="flex justify-start">
                <div className="px-3 py-2.5 rounded-2xl bg-tg-secondary-bg flex space-x-1">
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {!atBottom && !isLoading && (
        <button
          type="button"
          onClick={scrollToBottom}
          className="fixed right-4 bottom-28 z-20 w-11 h-11 rounded-full bg-tg-bg border border-tg-secondary-bg shadow-lg flex items-center justify-center text-tg-hint"
        >
          <ArrowDown size={20} />
          {unseenBelow > 0 && (
            <span className="absolute -top-1.5 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-tg-button text-tg-button-text text-[11px] font-bold flex items-center justify-center">
              {unseenBelow}
            </span>
          )}
        </button>
      )}

      {/* Composer */}
      <div className="safe-footer bg-tg-bg border-t border-tg-secondary-bg max-w-md mx-auto w-full">
        {isBlocked ? (
          <p className="text-center text-xs text-tg-hint px-4 py-4">
            Переписка недоступна: один из вас заблокировал другого.
          </p>
        ) : (
          <>
            {banner && (
              <div className="flex items-center px-4 pt-2 space-x-3">
                {editing ? <Pencil size={18} className="text-tg-accent" /> : <CornerUpLeft size={18} className="text-tg-accent" />}
                <div className="flex-1 border-l-2 border-tg-accent pl-2 overflow-hidden">
                  <div className="text-xs font-semibold text-tg-accent">
                    {editing ? 'Редактирование' : `Ответ: ${nameOf(banner.senderId)}`}
                  </div>
                  <div className="text-xs text-tg-hint truncate">{plainText(messagePreview(banner))}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (editing) setText(readDraft(conversationId));
                    setEditing(null);
                    setReplyTo(null);
                  }}
                  className="p-1 text-tg-hint"
                >
                  <X size={18} />
                </button>
              </div>
            )}

            {showFormat && !recorder.isRecording && (
              <div className="flex items-center px-3 pt-2 space-x-1">
                {[
                  { icon: Bold, marker: '**', title: 'Жирный' },
                  { icon: Italic, marker: '__', title: 'Курсив' },
                  { icon: Strikethrough, marker: '~~', title: 'Зачёркнутый' },
                  { icon: Code, marker: '`', title: 'Код' },
                  { icon: EyeOff, marker: '||', title: 'Скрытый текст' },
                ].map(({ icon: Icon, marker, title }) => (
                  <button
                    key={marker}
                    type="button"
                    title={title}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => wrapSelection(marker)}
                    className="p-2 rounded-lg text-tg-hint active:bg-tg-secondary-bg"
                  >
                    <Icon size={17} />
                  </button>
                ))}
                <button
                  type="button"
                  title="Блок кода"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => wrapSelection('```')}
                  className="px-2 py-1.5 rounded-lg text-tg-hint text-xs font-mono active:bg-tg-secondary-bg"
                >
                  {'</>'}
                </button>
              </div>
            )}

            {recorder.isRecording ? (
              <div className="flex items-center px-4 py-3 space-x-3">
                <span className="w-2.5 h-2.5 rounded-full bg-tg-destructive animate-pulse" />
                <span className="text-sm font-semibold tabular-nums">{formatDuration(recorder.seconds)}</span>
                <span className="flex-1 text-xs text-tg-hint">Идёт запись…</span>
                <button type="button" onClick={() => recorder.stop(true)} className="p-2 text-tg-destructive" title="Отменить">
                  <Trash2 size={20} />
                </button>
                <button
                  type="button"
                  onClick={() => recorder.stop()}
                  className="p-3 bg-tg-button text-tg-button-text rounded-full active:scale-95"
                  title="Отправить"
                >
                  <Send size={18} />
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex items-end px-2 pt-2 space-x-1">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowAttach((v) => !v)}
                    disabled={!!error || !!editing}
                    className="p-2.5 text-tg-hint disabled:opacity-40"
                    title="Прикрепить"
                  >
                    <Paperclip size={22} />
                  </button>
                  {showAttach && (
                    <div className="absolute bottom-12 left-0 z-30 bg-tg-bg border border-tg-secondary-bg rounded-2xl shadow-xl py-1 w-44">
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="flex items-center space-x-3 px-4 py-2.5 w-full text-sm active:bg-tg-secondary-bg"
                      >
                        <ImageIcon size={18} className="text-tg-accent" />
                        <span>Фото</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center space-x-3 px-4 py-2.5 w-full text-sm active:bg-tg-secondary-bg"
                      >
                        <FileText size={18} className="text-tg-accent" />
                        <span>Файл</span>
                      </button>
                    </div>
                  )}
                  <input ref={photoInputRef} type="file" accept="image/*" multiple hidden onChange={onPickPhotos} />
                  <input ref={fileInputRef} type="file" hidden onChange={onPickFile} />
                </div>

                <div className="flex-1 flex items-end bg-tg-secondary-bg rounded-2xl min-w-0">
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={text}
                    onChange={onTextChange}
                    onKeyDown={onKeyDown}
                    onFocus={() => setShowEmoji(false)}
                    placeholder="Сообщение..."
                    disabled={!!error}
                    maxLength={MAX_MESSAGE_LENGTH}
                    className="flex-1 min-w-0 bg-transparent resize-none px-3 py-2.5 text-sm focus:outline-none placeholder:text-tg-hint placeholder:opacity-70 max-h-36"
                  />
                  <button
                    type="button"
                    onClick={() => setShowFormat((v) => !v)}
                    className={`p-2.5 ${showFormat ? 'text-tg-accent' : 'text-tg-hint'}`}
                    title="Форматирование"
                  >
                    <Type size={19} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowEmoji((v) => !v);
                      inputRef.current?.blur();
                    }}
                    className={`p-2.5 pl-0 ${showEmoji ? 'text-tg-accent' : 'text-tg-hint'}`}
                    title="Эмодзи"
                  >
                    <Smile size={20} />
                  </button>
                </div>

                {text.trim() || editing || !recorder.isSupported ? (
                  <button
                    type="submit"
                    disabled={!text.trim() || !!error}
                    className="p-3 bg-tg-button text-tg-button-text rounded-full active:scale-95 disabled:opacity-50 transition-transform flex-shrink-0"
                    title="Отправить"
                  >
                    {editing ? <Pencil size={18} /> : <Send size={18} />}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startRecording}
                    disabled={!!error}
                    className="p-3 bg-tg-button text-tg-button-text rounded-full active:scale-95 disabled:opacity-50 transition-transform flex-shrink-0"
                    title="Голосовое сообщение"
                  >
                    <Mic size={18} />
                  </button>
                )}
              </form>
            )}
            {text.length > MAX_MESSAGE_LENGTH - 200 && (
              <p className="text-right text-[10px] text-tg-hint px-4 pt-1">
                {text.length}/{MAX_MESSAGE_LENGTH}
              </p>
            )}
            {showEmoji && <EmojiPicker onPick={insertAtCursor} />}
            <div className="h-2" />
          </>
        )}
      </div>

      {/* Message menu */}
      {menuFor && (
        <div className="fixed inset-0 z-40 bg-black/40 flex items-end" onClick={() => setMenuFor(null)}>
          <div
            className="w-full max-w-md mx-auto bg-tg-bg rounded-t-3xl p-4 pb-8 space-y-3 animate-slide-up"
            onClick={(e) => e.stopPropagation()}
          >
            {!menuFor.deletedAt && !isBlocked && (
              <div className="flex overflow-x-auto no-scrollbar space-x-1 pb-1">
                {REACTIONS.map((emoji) => {
                  const mine = menuFor.reactions.some((r) => r.mine && r.emoji === emoji);
                  return (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => toggleReaction(menuFor, emoji)}
                      className={`text-2xl w-11 h-11 rounded-full flex-shrink-0 active:scale-90 transition-transform ${
                        mine ? 'bg-tg-button/20' : 'bg-tg-secondary-bg'
                      }`}
                    >
                      <Emoji char={emoji} />
                    </button>
                  );
                })}
              </div>
            )}
            <div className="divide-y divide-tg-secondary-bg bg-tg-secondary-bg/40 rounded-2xl overflow-hidden">
              {!menuFor.deletedAt && !isBlocked && (
                <MenuItem icon={CornerUpLeft} label="Ответить" onClick={() => startReply(menuFor)} />
              )}
              {menuFor.content && !menuFor.deletedAt && (
                <MenuItem icon={Copy} label="Копировать текст" onClick={() => copyMessage(menuFor)} />
              )}
              {canEdit(menuFor) && <MenuItem icon={Pencil} label="Изменить" onClick={() => startEdit(menuFor)} />}
              {menuFor.senderId === myId && !menuFor.deletedAt && (
                <MenuItem icon={Trash2} label="Удалить у всех" danger onClick={() => deleteMessage(menuFor)} />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Photo viewer */}
      {viewer && (
        <div className="fixed inset-0 z-50 bg-black flex items-center justify-center" onClick={() => setViewer(null)}>
          <img src={viewer} alt="Фото" className="max-w-full max-h-full object-contain" />
          <button type="button" className="absolute safe-top-4 right-4 p-2 rounded-full bg-white/15 text-white">
            <X size={22} />
          </button>
        </div>
      )}
    </div>
  );
}

function MenuItem({
  icon: Icon,
  label,
  onClick,
  danger,
}: {
  icon: typeof Copy;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center space-x-3 w-full px-4 py-3 text-sm active:bg-tg-secondary-bg ${
        danger ? 'text-tg-destructive' : 'text-tg-text'
      }`}
    >
      <Icon size={18} />
      <span>{label}</span>
    </button>
  );
}
