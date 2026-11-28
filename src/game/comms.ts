import type { PlayerIndex } from './expedition.js';

export const MAX_CHAT_LENGTH = 240;
export type ChatMessage = { id: string; from: PlayerIndex; name: string; text: string };
export type VoiceSignal =
  | { kind: 'offer' | 'answer'; sdp: string }
  | { kind: 'ice'; candidate: RTCIceCandidateInit };

export function readVoiceSignal(value: unknown): VoiceSignal | null {
  if (!value || typeof value !== 'object') return null;
  const signal = value as Record<string, unknown>;
  if ((signal.kind === 'offer' || signal.kind === 'answer') && typeof signal.sdp === 'string' && signal.sdp.length <= 10_000) {
    return { kind: signal.kind, sdp: signal.sdp };
  }
  if (signal.kind !== 'ice' || !signal.candidate || typeof signal.candidate !== 'object') return null;
  const candidate = signal.candidate as Record<string, unknown>;
  if (typeof candidate.candidate !== 'string' || candidate.candidate.length > 1500) return null;
  return { kind: 'ice', candidate: {
    candidate: candidate.candidate,
    sdpMid: typeof candidate.sdpMid === 'string' ? candidate.sdpMid.slice(0, 100) : null,
    sdpMLineIndex: Number.isInteger(candidate.sdpMLineIndex) ? Number(candidate.sdpMLineIndex) : null,
    usernameFragment: typeof candidate.usernameFragment === 'string' ? candidate.usernameFragment.slice(0, 256) : undefined,
  } };
}
