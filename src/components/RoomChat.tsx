import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Mic, MicOff, Send, Volume2, X } from 'lucide-react';
import { MAX_CHAT_LENGTH } from '../game/comms';
import type { ChatMessage } from '../game/comms';
import type { PlayerIndex } from '../game/expedition';
import type { VoiceStatus } from '../game/roomVoice';

type Props = {
  messages: ChatMessage[];
  me: PlayerIndex;
  connected: boolean;
  voiceStatus: VoiceStatus;
  voiceError: string;
  micMuted: boolean;
  audioBlocked: boolean;
  onSend: (text: string) => void;
  onVoice: () => void;
  onMute: () => void;
  onPlayAudio: () => void;
  onClose: () => void;
};

const voiceLabels: Record<VoiceStatus, string> = {
  off: 'Microphone off',
  requesting: 'Waiting for microphone permission',
  waiting: 'Waiting for your partner to join voice',
  connecting: 'Connecting voice',
  connected: 'Voice connected',
};

export default function RoomChat(props: Props) {
  const [draft, setDraft] = useState('');
  const panel = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const sentAt = useRef(0);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [props.messages]);

  return <div className="chat-overlay" onKeyDown={event => {
    if (event.key === 'Escape') props.onClose();
    if (event.key !== 'Tab') return;
    const controls = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)');
    const first = controls?.[0];
    const last = controls?.[controls.length - 1];
    if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }}>
    <section ref={panel} className="room-chat" role="dialog" aria-modal="true" aria-labelledby="room-chat-title">
      <header className="chat-title">
        <h2 id="room-chat-title"><MessageCircle size={19} aria-hidden="true" /> Room chat</h2>
        <button className="glass icon-button" autoFocus aria-label="Close room chat" onClick={props.onClose}><X size={19} /></button>
      </header>
      <div className="voice-bar">
        <span role="status">{props.voiceError || voiceLabels[props.voiceStatus]}</span>
        <div className="voice-buttons">
          <button type="button" className="glass" onClick={props.onVoice} disabled={props.voiceStatus === 'off' && !props.connected}>
            {props.voiceStatus === 'off' ? <><Mic size={15} /> Join voice</> : <><MicOff size={15} /> Leave voice</>}
          </button>
          {props.voiceStatus !== 'off' && props.voiceStatus !== 'requesting' && (
            <button type="button" className="glass" aria-pressed={props.micMuted} onClick={props.onMute}>{props.micMuted ? 'Unmute mic' : 'Mute mic'}</button>
          )}
          {props.audioBlocked && <button type="button" className="glass" onClick={props.onPlayAudio}><Volume2 size={15} /> Play audio</button>}
        </div>
      </div>
      <div className="chat-history" ref={list} role="log" aria-label="Room messages" aria-live="polite">
        {!props.messages.length && <p className="chat-empty">Messages go to your partner in this room.</p>}
        {props.messages.map(message => <div className={'chat-message' + (message.from === props.me ? ' mine' : '')} key={message.id}>
          <strong>{message.from === props.me ? 'You' : message.name}</strong>
          <p>{message.text}</p>
        </div>)}
      </div>
      <form className="chat-compose" onSubmit={event => {
        event.preventDefault();
        const text = draft.trim();
        const now = Date.now();
        if (!text || !props.connected || now < sentAt.current + 675) return;
        sentAt.current = now;
        props.onSend(text);
        setDraft('');
      }}>
        <input aria-label="Message" placeholder={props.connected ? 'Message your partner' : 'Waiting for your partner'} value={draft}
          onChange={event => setDraft(event.target.value)} maxLength={MAX_CHAT_LENGTH} disabled={!props.connected} autoComplete="off" />
        <button className="primary" type="submit" disabled={!props.connected || !draft.trim()} aria-label="Send message"><Send size={18} /></button>
      </form>
    </section>
  </div>;
}
