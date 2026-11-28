import type { VoiceSignal } from './comms';

export type VoiceStatus = 'off' | 'requesting' | 'waiting' | 'connecting' | 'connected';
type VoiceCallbacks = {
  send: (message: object) => void;
  status: (status: VoiceStatus) => void;
  error: (message: string) => void;
  audio: (stream: MediaStream | null) => void;
};

function iceServers(): RTCIceServer[] {
  const configured = import.meta.env.VITE_VOICE_ICE_SERVERS;
  return configured ? JSON.parse(configured) as RTCIceServer[] : [{ urls: 'stun:stun.l.google.com:19302' }];
}

export class RoomVoice {
  private stream: MediaStream | null = null;
  private peer: RTCPeerConnection | null = null;
  private candidates: RTCIceCandidateInit[] = [];
  private timeout?: number;
  private generation = 0;

  constructor(private callbacks: VoiceCallbacks) {}

  async join() {
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      this.callbacks.error('Voice needs a supported browser on HTTPS or localhost.');
      return;
    }
    this.callbacks.error('');
    this.callbacks.status('requesting');
    const generation = ++this.generation;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
        channelCount: { ideal: 1 },
      } });
      if (generation !== this.generation) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.stream = stream;
      stream.getAudioTracks().forEach(track => {
        track.onended = () => {
          if (this.stream === stream) this.fail('The microphone stopped. Join voice to try again.');
        };
      });
      this.callbacks.status('waiting');
      this.callbacks.send({ type: 'voice-ready', ready: true });
    } catch {
      if (generation === this.generation) this.fail('Microphone access is unavailable. You can still use text chat.');
    }
  }

  mute(muted: boolean) {
    this.stream?.getAudioTracks().forEach(track => { track.enabled = !muted; });
  }

  leave(notify = true) {
    this.generation++;
    if (notify && this.stream) this.callbacks.send({ type: 'voice-ready', ready: false });
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    this.closePeer();
    this.callbacks.status('off');
  }

  presence(ready: [boolean, boolean], slot: number) {
    if (!this.stream) return;
    if (!ready.every(Boolean)) {
      this.closePeer();
      this.callbacks.status('waiting');
      return;
    }
    if (!this.peer && slot === 0) void this.offer();
  }

  async signal(signal: VoiceSignal) {
    if (!this.stream) return;
    let peer = this.peer;
    try {
      if (signal.kind === 'ice') {
        if (peer?.remoteDescription) await peer.addIceCandidate(signal.candidate);
        else this.candidates.push(signal.candidate);
        return;
      }
      if (signal.kind === 'offer' && !peer) peer = this.openPeer();
      if (!peer) return;
      await peer.setRemoteDescription({ type: signal.kind, sdp: signal.sdp });
      if (peer !== this.peer) return;
      for (const candidate of this.candidates.splice(0)) await peer.addIceCandidate(candidate);
      if (signal.kind === 'offer') {
        await peer.setLocalDescription(await peer.createAnswer());
        this.sendDescription(peer);
      }
    } catch {
      if (peer === this.peer) this.fail('Voice setup failed. Rejoin voice to try again.');
    }
  }

  private async offer() {
    let peer: RTCPeerConnection | null = null;
    try {
      peer = this.openPeer();
      await peer.setLocalDescription(await peer.createOffer());
      this.sendDescription(peer);
    } catch {
      if (peer === this.peer) this.fail('Voice setup failed. Rejoin voice to try again.');
    }
  }

  private openPeer() {
    const peer = new RTCPeerConnection({ iceServers: iceServers() });
    this.peer = peer;
    this.callbacks.status('connecting');
    this.timeout = window.setTimeout(() => {
      if (this.peer === peer && peer.connectionState !== 'connected') this.fail('Voice could not connect on this network. Text chat is still available.');
    }, 18_000);
    this.stream!.getAudioTracks().forEach(track => peer.addTrack(track, this.stream!));
    peer.onicecandidate = event => {
      if (peer === this.peer && event.candidate) {
        this.callbacks.send({ type: 'voice-signal', signal: { kind: 'ice', candidate: event.candidate.toJSON() } });
      }
    };
    peer.ontrack = event => {
      if (peer === this.peer) this.callbacks.audio(event.streams[0] ?? new MediaStream([event.track]));
    };
    peer.onconnectionstatechange = () => {
      if (peer !== this.peer) return;
      clearTimeout(this.timeout);
      if (peer.connectionState === 'connected') {
        this.callbacks.status('connected');
      } else if (peer.connectionState === 'failed') {
        this.fail('Voice could not connect on this network. Text chat is still available.');
      } else if (peer.connectionState === 'disconnected' || peer.connectionState === 'connecting') {
        this.callbacks.status('connecting');
        this.timeout = window.setTimeout(() => {
          if (peer === this.peer && peer.connectionState !== 'connected') this.fail('Voice disconnected. Join voice to try again.');
        }, 18_000);
      }
    };
    return peer;
  }

  private sendDescription(peer: RTCPeerConnection) {
    const description = peer.localDescription;
    if (peer === this.peer && description) {
      this.callbacks.send({ type: 'voice-signal', signal: { kind: description.type, sdp: description.sdp } });
    }
  }

  private closePeer() {
    clearTimeout(this.timeout);
    const peer = this.peer;
    this.peer = null;
    if (peer) peer.close();
    this.candidates = [];
    this.callbacks.audio(null);
  }

  private fail(message: string) {
    this.leave();
    this.callbacks.error(message);
  }
}
