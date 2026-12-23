import axios from 'axios';

export type MessageType = 'text' | 'image' | 'file' | 'voice' | 'reaction';

export interface Attachment {
  url: string;
  thumbUrl?: string;
  mime: string;
  size: number;
  name?: string;
  width?: number;
  height?: number;
  duration?: number;
}

export interface Reaction {
  emoji: string;
  count: number;
  mine: boolean;
}

export interface ChatMessage {
  id: number;
  senderId: number;
  type: MessageType;
  content: string;
  attachment: Attachment | null;
  createdAt: string;
  updatedAt: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  replyTo: {
    id: number;
    senderId: number;
    type: MessageType;
    content: string;
    deleted: boolean;
    attachment: Attachment | null;
  } | null;
  reactions: Reaction[];
  /** Set on messages that are still being sent from this device */
  pending?: boolean;
  failed?: boolean;
  localId?: string;
}

/** Fills fields an older API version may not send. */
export function normalizeMessage(raw: Partial<ChatMessage> & { id: number; senderId: number; createdAt: string }): ChatMessage {
  return {
    type: 'text',
    content: '',
    attachment: null,
    updatedAt: null,
    editedAt: null,
    deletedAt: null,
    deliveredAt: null,
    readAt: null,
    replyTo: null,
    ...raw,
    reactions: Array.isArray(raw.reactions) ? raw.reactions : [],
  } as ChatMessage;
}

export const normalizeMessages = (list: unknown): ChatMessage[] =>
  Array.isArray(list) ? list.map((m) => normalizeMessage(m)) : [];

export const MAX_MESSAGE_LENGTH = 4096;
export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥', '🙏', '👏', '😍', '🎉', '🤝', '👎'];
export const WAVES = ['👋', '❤️', '🔥', '😊', '👍', '✨'];
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_VOICE_SECONDS = 180;

// The reverse proxy may refuse request bodies over 1 MB, so bigger files go in parts
const PART_BYTES = 768 * 1024;

function randomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface UploadOptions {
  kind: 'image' | 'file' | 'voice';
  name?: string | undefined;
  mime?: string | undefined;
  duration?: number | undefined;
  caption?: string | undefined;
  replyToId?: number | null | undefined;
  onProgress?: ((fraction: number) => void) | undefined;
}

export async function uploadAttachment(conversationId: number, blob: Blob, options: UploadOptions): Promise<ChatMessage> {
  const params: Record<string, string | number> = { kind: options.kind };
  if (options.name) params.name = options.name.slice(0, 255);
  if (options.mime || blob.type) params.mime = (options.mime || blob.type).slice(0, 100);
  if (options.duration != null) params.duration = Math.round(options.duration * 10) / 10;
  if (options.caption) params.caption = options.caption;
  if (options.replyToId) params.replyToId = options.replyToId;

  if (blob.size <= PART_BYTES) {
    const response = await axios.post(`/chats/${conversationId}/attachments`, blob, {
      params,
      headers: { 'Content-Type': blob.type || 'application/octet-stream' },
      onUploadProgress: (e) => e.total && options.onProgress?.(e.loaded / e.total),
    });
    return normalizeMessage(response.data.data);
  }

  const uploadId = randomId();
  for (let offset = 0; offset < blob.size; offset += PART_BYTES) {
    const part = blob.slice(offset, offset + PART_BYTES);
    await axios.post(`/chats/${conversationId}/uploads/${uploadId}`, part, {
      params: { offset },
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    options.onProgress?.(Math.min(1, (offset + part.size) / blob.size));
  }
  const response = await axios.post(`/chats/${conversationId}/attachments`, null, {
    params: { ...params, uploadId },
  });
  return normalizeMessage(response.data.data);
}

const IMAGE_MAX_SIDE = 1600;

/** Shrinks a photo before upload and drops its metadata (GPS included). */
export async function compressImage(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Encoding failed'))), 'image/jpeg', 0.85)
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function errorCode(err: unknown): string | undefined {
  return (err as { response?: { data?: { error?: { code?: string } } } })?.response?.data?.error?.code;
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} Б`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} КБ`;
  return `${(size / 1024 / 1024).toFixed(1)} МБ`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function messagePreview(m: { type: MessageType; content: string; deleted?: boolean; deletedAt?: string | null; attachment?: Attachment | null }): string {
  if (m.deleted || m.deletedAt) return 'Сообщение удалено';
  switch (m.type) {
    case 'image':
      return m.content ? `🖼 ${m.content}` : '🖼 Фото';
    case 'file':
      return `📎 ${m.attachment?.name || 'Файл'}`;
    case 'voice':
      return `🎤 Голосовое сообщение${m.attachment?.duration ? ` (${formatDuration(m.attachment.duration)})` : ''}`;
    case 'reaction':
      return `${m.content} Реакция с карты`;
    default:
      return m.content;
  }
}
