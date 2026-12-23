import axios from 'axios';

export interface LiveHost {
  id: number;
  displayName: string;
  avatarUrl?: string | null;
  username?: string | null;
}

export interface LiveStreamInfo {
  id: number;
  title: string;
  startedAt: string;
  viewers: number;
  maxViewers: number;
  isFull: boolean;
  host: LiveHost;
}

export interface LiveViewer {
  userId: number;
  session: string;
  displayName: string;
  avatarUrl?: string | null;
}

export interface JoinedStream extends LiveStreamInfo {
  isHost: boolean;
  cursor: string;
  session?: string;
  viewerList?: LiveViewer[];
  iceServers: RTCIceServer[];
}

export interface LiveChatMessage {
  id: string;
  userId: number;
  displayName: string;
  avatarUrl?: string | null;
  text: string;
  isHost: boolean;
}

export type LiveEvent =
  | { type: 'joined'; data: LiveViewer & { viewers: number } }
  | { type: 'left'; data: { userId: number; session: string; viewers: number } }
  | { type: 'signal'; data: { from: number; session: string; kind: 'offer' | 'answer' | 'bye'; sdp: string | null } }
  | { type: 'chat'; data: LiveChatMessage }
  | { type: 'reaction'; data: { userId: number; emoji: string } }
  | { type: 'removed'; data: Record<string, never> }
  | { type: 'ended'; data: Record<string, never> };

export const LIVE_REACTIONS = ['❤️', '🔥', '👏', '😂', '😮', '👍'];
export const MAX_LIVE_CHAT = 300;

export async function listStreams(): Promise<LiveStreamInfo[]> {
  const response = await axios.get('/live');
  return response.data.data as LiveStreamInfo[];
}

export async function startStream(title: string): Promise<JoinedStream> {
  const response = await axios.post('/live/start', { title });
  return response.data.data as JoinedStream;
}

export async function joinStream(id: number): Promise<JoinedStream> {
  const response = await axios.post(`/live/${id}/join`);
  return response.data.data as JoinedStream;
}

export const endStream = (id: number) => axios.post(`/live/${id}/end`);
export const leaveStream = (id: number) => axios.post(`/live/${id}/leave`);
export const removeViewer = (id: number, userId: number) => axios.post(`/live/${id}/remove`, { userId });
export const sendChat = (id: number, text: string) => axios.post(`/live/${id}/chat`, { text });
export const sendReaction = (id: number, emoji: string) => axios.post(`/live/${id}/reaction`, { emoji });

export function sendSignal(id: number, to: number, session: string, kind: 'offer' | 'answer' | 'bye', sdp?: string) {
  return axios.post(`/live/${id}/signal`, { to, session, kind, sdp: sdp ?? null });
}

interface EventsPage {
  events: LiveEvent[];
  cursor: string;
  reset: boolean;
  ended: boolean;
  viewers?: number;
}

export interface ChannelHandlers {
  onEvent: (event: LiveEvent) => void;
  /** The server lost track of us (restart or a long pause): join again. */
  onReset: () => void;
  onViewers?: (count: number) => void;
}

/**
 * Long-polls /live/:id/events and hands each event over. Polling also keeps the
 * host's stream, or a viewer's seat, alive on the server.
 */
export class LiveChannel {
  private stopped = false;
  private controller: AbortController | null = null;

  constructor(private streamId: number, private cursor: string, private handlers: ChannelHandlers) {}

  start(): void {
    void this.loop();
  }

  setCursor(cursor: string): void {
    this.cursor = cursor;
  }

  stop(): void {
    this.stopped = true;
    this.controller?.abort();
  }

  private async loop(): Promise<void> {
    let failures = 0;
    while (!this.stopped) {
      this.controller = new AbortController();
      try {
        const response = await axios.get(`/live/${this.streamId}/events`, {
          params: { since: this.cursor, wait: 15 },
          signal: this.controller.signal,
          timeout: 25_000,
        });
        failures = 0;
        const page = response.data.data as EventsPage;
        if (this.stopped) return;
        if (page.reset) {
          if (page.ended) {
            this.handlers.onEvent({ type: 'ended', data: {} });
            return;
          }
          this.handlers.onReset();
          return;
        }
        this.cursor = page.cursor;
        if (typeof page.viewers === 'number') this.handlers.onViewers?.(page.viewers);
        for (const event of page.events) {
          this.handlers.onEvent(event);
          if (event.type === 'ended' || event.type === 'removed') {
            this.stopped = true;
            return;
          }
        }
        if (page.ended) {
          this.handlers.onEvent({ type: 'ended', data: {} });
          return;
        }
      } catch (err) {
        if (this.stopped || axios.isCancel(err)) return;
        failures += 1;
        await new Promise((resolve) => setTimeout(resolve, Math.min(8000, 800 * failures)));
      }
    }
  }
}
