/**
 * The media side of a live stream. Today video goes peer to peer: the host's phone
 * keeps one WebRTC connection per viewer (a "mesh"), and our API only passes the
 * offers and answers. Pages talk to the HostMedia/ViewerMedia interfaces only, so a
 * media server (an SFU such as LiveKit) can be plugged in later behind the same calls.
 *
 * Offers and answers are sent once ICE gathering is done (no trickle), which keeps
 * the number of signaling requests to one each way per viewer.
 */

export type PeerState = 'connecting' | 'connected' | 'failed' | 'closed';

export interface HostMedia {
  addViewer(userId: number, session: string): Promise<void>;
  removeViewer(userId: number): void;
  handleAnswer(userId: number, session: string, sdp: string): Promise<void>;
  replaceVideoTrack(track: MediaStreamTrack): Promise<void>;
  closeAll(): void;
}

export interface ViewerMedia {
  handleOffer(session: string, sdp: string): Promise<void>;
  close(): void;
}

type SendSignal = (to: number, session: string, kind: 'offer' | 'answer' | 'bye', sdp?: string) => Promise<unknown>;

const GATHER_TIMEOUT_MS = 3000;
/** What a phone can usually upload in total; it is shared between viewers. */
const UPLOAD_BUDGET_BPS = 2_400_000;
const MIN_BITRATE_BPS = 250_000;
const MAX_BITRATE_BPS = 1_500_000;

function waitForGathering(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', check);
      clearTimeout(timer);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete') done();
    };
    const timer = setTimeout(done, GATHER_TIMEOUT_MS);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

function watchState(pc: RTCPeerConnection, onState: (state: PeerState) => void) {
  const report = () => {
    const state = pc.connectionState;
    if (state === 'connected') onState('connected');
    else if (state === 'failed') onState('failed');
    else if (state === 'closed') onState('closed');
    else onState('connecting');
  };
  pc.addEventListener('connectionstatechange', report);
  // Older Safari has no connectionState; ICE state tells the same story
  pc.addEventListener('iceconnectionstatechange', () => {
    if (pc.connectionState) return;
    const ice = pc.iceConnectionState;
    if (ice === 'connected' || ice === 'completed') onState('connected');
    else if (ice === 'failed') onState('failed');
  });
}

interface HostPeer {
  pc: RTCPeerConnection;
  session: string;
}

export class P2PHost implements HostMedia {
  private peers = new Map<number, HostPeer>();

  constructor(
    private stream: MediaStream,
    private iceServers: RTCIceServer[],
    private send: SendSignal,
    private onPeerState: (userId: number, state: PeerState) => void,
  ) {}

  async addViewer(userId: number, session: string): Promise<void> {
    this.removeViewer(userId);
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    this.peers.set(userId, { pc, session });
    watchState(pc, (state) => {
      if (this.peers.get(userId)?.pc === pc) this.onPeerState(userId, state);
    });
    for (const track of this.stream.getTracks()) pc.addTrack(track, this.stream);
    this.applyBitrates();
    try {
      await pc.setLocalDescription(await pc.createOffer());
      await waitForGathering(pc);
      if (this.peers.get(userId)?.pc !== pc || !pc.localDescription) return;
      await this.send(userId, session, 'offer', pc.localDescription.sdp);
    } catch {
      if (this.peers.get(userId)?.pc === pc) {
        this.onPeerState(userId, 'failed');
        this.removeViewer(userId);
      }
    }
  }

  removeViewer(userId: number): void {
    const peer = this.peers.get(userId);
    if (!peer) return;
    this.peers.delete(userId);
    peer.pc.close();
    this.applyBitrates();
  }

  async handleAnswer(userId: number, session: string, sdp: string): Promise<void> {
    const peer = this.peers.get(userId);
    if (!peer || peer.session !== session || peer.pc.signalingState !== 'have-local-offer') return;
    try {
      await peer.pc.setRemoteDescription({ type: 'answer', sdp });
      // Some browsers only take encoding limits once the connection is negotiated
      this.applyBitrates();
    } catch {
      this.onPeerState(userId, 'failed');
    }
  }

  async replaceVideoTrack(track: MediaStreamTrack): Promise<void> {
    const old = this.stream.getVideoTracks()[0];
    if (old) {
      this.stream.removeTrack(old);
      old.stop();
    }
    this.stream.addTrack(track);
    await Promise.all(
      [...this.peers.values()].flatMap(({ pc }) =>
        pc.getSenders().filter((s) => s.track?.kind === 'video')
          .map((s) => s.replaceTrack(track).catch(() => undefined)),
      ),
    );
  }

  /** Splits the upload between viewers, so one more viewer lowers everyone's quality a bit. */
  private applyBitrates(): void {
    const count = Math.max(1, this.peers.size);
    const perViewer = Math.max(MIN_BITRATE_BPS, Math.min(MAX_BITRATE_BPS, Math.floor(UPLOAD_BUDGET_BPS / count)));
    const scale = count >= 6 ? 2 : count >= 3 ? 1.5 : 1;
    for (const { pc } of this.peers.values()) {
      for (const sender of pc.getSenders()) {
        if (sender.track?.kind !== 'video') continue;
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
        params.encodings[0]!.maxBitrate = perViewer;
        params.encodings[0]!.scaleResolutionDownBy = scale;
        sender.setParameters(params).catch(() => undefined);
      }
    }
  }

  closeAll(): void {
    for (const userId of [...this.peers.keys()]) this.removeViewer(userId);
  }
}

export class P2PViewer implements ViewerMedia {
  private pc: RTCPeerConnection | null = null;

  constructor(
    private hostId: number,
    private iceServers: RTCIceServer[],
    private send: SendSignal,
    private onStream: (stream: MediaStream) => void,
    private onState: (state: PeerState) => void,
  ) {}

  async handleOffer(session: string, sdp: string): Promise<void> {
    this.pc?.close();
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    this.pc = pc;
    watchState(pc, (state) => {
      if (this.pc === pc) this.onState(state);
    });
    pc.addEventListener('track', (event) => {
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      this.onStream(stream);
    });
    this.onState('connecting');
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await waitForGathering(pc);
      if (this.pc !== pc || !pc.localDescription) return;
      await this.send(this.hostId, session, 'answer', pc.localDescription.sdp);
    } catch {
      if (this.pc === pc) this.onState('failed');
    }
  }

  close(): void {
    this.pc?.close();
    this.pc = null;
  }
}

export function liveSupported(): boolean {
  return typeof window !== 'undefined' && 'RTCPeerConnection' in window;
}

export function cameraSupported(): boolean {
  return liveSupported() && !!navigator.mediaDevices?.getUserMedia;
}

export async function openCamera(facing: 'user' | 'environment'): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } },
    audio: { echoCancellation: true, noiseSuppression: true },
  });
}

export async function openVideoOnly(facing: 'user' | 'environment'): Promise<MediaStreamTrack> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } },
  });
  return stream.getVideoTracks()[0]!;
}
