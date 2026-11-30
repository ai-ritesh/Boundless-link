import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, CircleHelp, Compass, Copy, Gem, Heart, Link2, MessageCircle, Mic, MicOff, RotateCcw, Shield, Sparkles, Users, X } from 'lucide-react';
import ExpeditionCanvas from './components/ExpeditionCanvas';
import RoomChat from './components/RoomChat';
import { RoomVoice } from './game/roomVoice';
import { RoomMotion } from './game/motion';
import type { VoiceStatus } from './game/roomVoice';
import type { ChatMessage } from './game/comms';
import { CONDUIT_CHARGE_TICKS, controlNames, MAX_HEARTS, neutral, newRun, objective, resetAtCheckpoint, step, STEP_RATE, TITAN_CHARGE } from './game/expedition';
import type { Controls, PlayerIndex, Run, ServerMessage } from './game/expedition';
import { lobbyRun } from './game/render';
import { bossNames, openingZones, routeFor } from './game/trail';

type Names = [string | null, string | null];
type Session = { mode: 'solo' | 'local' | 'online'; code: string; slot: PlayerIndex; token: string };
type Status = 'idle' | 'connecting' | 'connected' | 'reconnecting';
const keys = [
  { left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'], jump: ['Space', 'KeyW'], brace: ['KeyE', 'KeyS', 'ShiftLeft'] },
  { left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'], jump: ['ArrowUp', 'Enter'], brace: ['ArrowDown', 'ShiftRight', 'Slash'] },
];
const emptyNames = (): Names => [null, null];
const inviteCode = () => (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
function getHud(run: Run) {
  const route = routeFor(run.seed, run.stage);
  const gate = route.gates[run.gates.indexOf(false)];
  const gateIndex = run.gates.indexOf(false);
  const occupied = run.occupied.filter(Boolean).length;
  const bells = run.bellRings.filter(ring => ring && ring.until > run.tick).length;
  const charge = Math.floor(run.charge / CONDUIT_CHARGE_TICKS * 10) * 10;
  const progress = gate?.kind === 'plates' ? occupied + ' / 2 plates'
    : gate?.kind === 'conduit' ? (charge ? charge + '% charged' : occupied + ' / 2 pylons')
    : gate?.kind === 'bells' && bells ? bells + ' / 2 bells'
    : gate?.kind === 'blooms' ? run.blooms.filter(Boolean).length + ' / 3 blooms'
    : '';
  return {
    stage: run.stage, zone: run.stage ? route.name : openingZones[Math.min(run.checkpoint, openingZones.length - 1)],
    gates: run.gatesOpened, gems: run.gemsFound, hearts: run.hearts, objective: objective(run), progress,
    keyStatus: gate?.key ? (run.keys[gateIndex] ? 'Key found' : 'Key hidden') : '',
    boss: route.arena && run.boss?.hp && run.boss.phase !== 'idle' ? {
      name: bossNames[route.arena.kind], hp: run.boss.hp, maxHp: run.boss.maxHp,
      power: route.arena.kind === 'titan' && run.boss.phase === 'recover' ? Math.floor(run.boss.charge * 10 / TITAN_CHARGE) * 10 : null,
    } : null,
    reaction: run.reaction && run.reaction.until > run.tick ? run.reaction : null,
  };
}
const gameKeys = new Set(keys.flatMap(layout => Object.values(layout).flat()));
const touchKeys = {
  left: [ArrowLeft, 'Move left'], right: [ArrowRight, 'Move right'], up: [ChevronUp, 'Swim up'],
  down: [ChevronDown, 'Swim down'], brace: [Shield, 'Brace'], jump: [ChevronUp, 'Jump or swim boost'],
} as const;
const reactions = {
  tumble: 'Gravity wins this round. Back to the lantern!',
  bump: 'Boop! Watch for the next attack.',
  wisp: 'Wisp befriended. It just wanted a little attention.',
  gate: 'Gate open! High five, climbers.',
  checkpoint: 'Lantern lit. Hearts full. Snack break?',
  gem: 'Ooh, shiny! One more for the pocket.',
  trail: 'New trail unlocked! The snack stash can wait.',
  spring: 'Boing! Look up for a drifting gem.',
  bloom: 'Pop! One more flower for the gate.',
  key: 'Found a hidden key!',
  tryAgain: 'That number doesn’t fit. Try another.',
  bossHit: 'Lantern strike!',
  crumble: 'Crack! Jump before the road gives way.',
  power: 'Lantern surge! The Titan’s armor is breaking.',
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [name, setName] = useState('');
  const [code, setCode] = useState(inviteCode);
  const [error, setError] = useState('');
  const [help, setHelp] = useState(false);
  const [copied, setCopied] = useState(false);
  const [active, setActive] = useState<PlayerIndex>(0);
  const [hud, setHud] = useState(() => getHud(newRun()));
  const [names, setNames] = useState<Names>(emptyNames);
  const [chatOpen, setChatOpen] = useState(false);
  const chatOpenRef = useRef(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unread, setUnread] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('off');
  const [voiceError, setVoiceError] = useState('');
  const [micMuted, setMicMuted] = useState(false);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const chatToggle = useRef<HTMLButtonElement>(null);
  const live = useRef(newRun());
  const [roomMotion] = useState(() => new RoomMotion());
  const nameRef = useRef<Names>(emptyNames());
  const preview = useRef(lobbyRun());
  const socket = useRef<WebSocket | null>(null);
  const [voice] = useState(() => new RoomVoice({ send, status: setVoiceStatus, error: setVoiceError, audio: setRemoteStream }));
  const retry = useRef<number | undefined>(undefined);
  const attempt = useRef(0);
  const held = useRef(new Set<string>());
  const touch = useRef(new Map<number, keyof Controls>());
  const input = useRef<[Controls, Controls]>([neutral(), neutral()]);
  const hudSignature = useRef('');
  const local = session?.mode === 'local';
  const solo = session?.mode === 'solo';
  const offline = local || solo;
  const waiting = session?.mode === 'online' && (status !== 'connected' || !names.every(Boolean));

  function accept(run: Run, nextNames: Names) {
    live.current = run;
    if (nameRef.current.some((value, i) => value !== nextNames[i])) {
      nameRef.current = nextNames;
      setNames(nextNames);
    }
    const nextHud = getHud(run);
    const signature = JSON.stringify(nextHud);
    if (hudSignature.current !== signature) {
      hudSignature.current = signature;
      setHud(nextHud);
    }
  }

  function send(payload: object) {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(payload));
  }

  function sendInput(controls: Controls) {
    if (socket.current?.readyState !== WebSocket.OPEN) return;
    send({ type: 'input', ...controls, sequence: roomMotion.input(controls, performance.now()) });
  }

  function enter(next: Session) {
    sessionRef.current = next;
    setSession(next);
    setActive(next.slot);
  }

  function connect(payload: object, startupDeadline?: number) {
    clearTimeout(retry.current);
    const id = ++attempt.current;
    socket.current?.close();
    setStatus(sessionRef.current ? 'reconnecting' : 'connecting');
    setError('');
    let ws: WebSocket;
    try {
      const address = import.meta.env.VITE_GAME_WS_URL?.trim() || (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
      if (startupDeadline === undefined && new URL(address).hostname.endsWith('.onrender.com')) {
        startupDeadline = Date.now() + 75_000;
      }
      ws = new WebSocket(address);
    } catch {
      setStatus('idle');
      setError('The game server address is invalid.');
      return;
    }
    socket.current = ws;
    let timeout = window.setTimeout(() => ws.close(), startupDeadline ? Math.max(1000, startupDeadline - Date.now()) : 7000);
    let failed = false;
    ws.onopen = () => {
      if (id !== attempt.current) return;
      clearTimeout(timeout);
      timeout = window.setTimeout(() => ws.close(), 7000);
      ws.send(JSON.stringify(payload));
    };
    ws.onmessage = event => {
      if (id !== attempt.current) return;
      const msg = JSON.parse(event.data) as ServerMessage;
      if (msg.type === 'chat') {
        setMessages(previous => [...previous.slice(-49), msg.message]);
        if (msg.message.from !== sessionRef.current?.slot && !chatOpenRef.current) setUnread(true);
        return;
      }
      if (msg.type === 'voice-presence') {
        const current = sessionRef.current;
        if (current?.mode === 'online') voice.presence(msg.ready, current.slot);
        return;
      }
      if (msg.type === 'voice-signal') {
        void voice.signal(msg.signal);
        return;
      }
      if (msg.type === 'error' || (msg.type === 'welcome' && (!Array.isArray(msg.run?.keys) || !Array.isArray(msg.run?.crumbles)))) {
        clearTimeout(timeout);
        failed = true;
        sessionRef.current = null;
        setSession(null);
        clearChat();
        setError(msg.type === 'error' ? msg.message : 'The multiplayer server is running an older game build. Update it and reload the page.');
        setStatus('idle');
        ws.close();
        return;
      }
      if (msg.type === 'welcome') {
        clearTimeout(timeout);
        roomMotion.clear(msg.slot);
        enter({ mode: 'online', code: msg.code, slot: msg.slot, token: msg.token });
        setCode(msg.code);
        setStatus('connected');
        sendInput(input.current[0]);
      }
      roomMotion.push(msg.run, performance.now(), msg.type === 'state' ? msg.inputSequence : undefined, msg.names.every(Boolean));
      accept(msg.run, msg.names);
    };
    ws.onclose = () => {
      clearTimeout(timeout);
      if (id !== attempt.current || failed) return;
      voice.leave(false);
      const current = sessionRef.current;
      if (current?.mode === 'online') {
        setStatus('reconnecting');
        retry.current = window.setTimeout(() => connect({ type: 'resume', code: current.code, token: current.token }), 1200);
      } else if (startupDeadline && Date.now() < startupDeadline) {
        retry.current = window.setTimeout(() => connect(payload, startupDeadline), 2500);
      } else {
        setStatus('idle');
        setError(location.protocol === 'https:' && !import.meta.env.VITE_GAME_WS_URL?.trim()
          ? 'The online room server is unavailable. You can still play Solo Adventure or local co-op.'
          : 'Could not connect to the multiplayer server. Check that it is running and try again.');
      }
    };
  }

  function leave() {
    ++attempt.current;
    clearTimeout(retry.current);
    clearChat();
    send({ type: 'leave' });
    socket.current?.close();
    socket.current = null;
    roomMotion.clear();
    sessionRef.current = null;
    setSession(null);
    setStatus('idle');
    setHelp(false);
    setCopied(false);
    setError('');
  }

  function clearChat() {
    voice.leave(false);
    setVoiceError('');
    setMessages([]);
    setUnread(false);
    chatOpenRef.current = false;
    setChatOpen(false);
  }

  function toggleChat(open: boolean) {
    chatOpenRef.current = open;
    setChatOpen(open);
    if (open) setUnread(false);
    else chatToggle.current?.focus();
  }

  function toggleVoice() {
    if (voiceStatus !== 'off') voice.leave();
    else {
      setMicMuted(false);
      void voice.join();
    }
  }

  function playAudio() {
    const element = audio.current;
    if (element?.srcObject) void element.play().then(() => setAudioBlocked(false), () => setAudioBlocked(true));
  }

  useEffect(() => {
    const element = audio.current;
    if (!element) return;
    element.volume = 0.65;
    element.srcObject = remoteStream;
    if (remoteStream) playAudio();
    else setAudioBlocked(false);
    return () => { element.srcObject = null; };
  }, [remoteStream]);

  function localPlay(mode: 'solo' | 'local') {
    ++attempt.current;
    clearTimeout(retry.current);
    socket.current?.close();
    socket.current = null;
    setError('');
    const alone = mode === 'solo';
    accept(newRun(undefined, alone), [name.trim() || 'Sol', alone ? null : 'Luna']);
    enter({ mode, code: '', token: '', slot: 0 });
    setStatus('connected');
  }

  function refreshControls() {
    const next: [Controls, Controls] = [neutral(), neutral()];
    keys.forEach((layout, index) => {
      const slot = local ? (index === 0 ? active : 1 - active) : 0;
      for (const key of controlNames) next[slot][key] ||= layout[key].some(code => held.current.has(code));
    });
    for (const key of touch.current.values()) next[local ? active : 0][key] = true;
    if (!offline && controlNames.some(key => next[0][key] !== input.current[0][key])) sendInput(next[0]);
    input.current = next;
  }

  useEffect(() => {
    if (!session) return;
    function release() {
      held.current.clear();
      touch.current.clear();
      refreshControls();
    }
    function keyDown(event: KeyboardEvent) {
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable]')) return;
      if (event.target instanceof HTMLElement && event.target.closest('button:focus-visible, input, textarea')) {
        if (event.code === 'Space' || event.code === 'Enter') return;
      }
      if (help || waiting || chatOpen) return;
      if (local && event.code === 'KeyQ' && !event.repeat) setActive(index => index === 0 ? 1 : 0);
      if (!gameKeys.has(event.code)) return;
      event.preventDefault();
      held.current.add(event.code);
      refreshControls();
    }
    function keyUp(event: KeyboardEvent) {
      if (held.current.delete(event.code)) refreshControls();
    }
    release();
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', release);
      release();
    };
  }, [session, active, help, waiting, chatOpen]);

  useEffect(() => {
    if (!offline || help) return;
    const tick = 1000 / STEP_RATE;
    let last = performance.now();
    let carry = 0;
    let frame: number;
    function update(now: number) {
      carry = Math.min(carry + now - last, tick * 5);
      last = now;
      if (carry >= tick) {
        while (carry >= tick) {
          step(live.current, input.current);
          carry -= tick;
        }
        accept(live.current, nameRef.current);
      }
      frame = requestAnimationFrame(update);
    }
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [offline, help]);

  useEffect(() => () => {
    ++attempt.current;
    clearTimeout(retry.current);
    voice.leave(false);
    socket.current?.close();
  }, []);

  async function copyInvite() {
    if (!session) return;
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('room', session.code);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
    } catch {
      window.prompt('Copy this invite link', url.toString());
    }
  }

  function join(event: FormEvent) {
    event.preventDefault();
    if (code.length === 4) connect({ type: 'join', code, name });
  }

  function reset() {
    if (offline) {
      if (!live.current.invulnerable) resetAtCheckpoint(live.current);
    } else send({ type: 'reset' });
  }

  if (!session) return (
    <main className="lobby">
      <div className="lobby-layout">
        <section className="lobby-card" aria-label="Game lobby">
          <div className="wordmark"><Link2 size={22} aria-hidden="true" /> Boundless Link</div>
          <div className="lobby-intro">
            <h1>Climb<span className="title-gap"> </span><br />together<span>.</span></h1>
            <p>Cross broken roads, hunt for hidden keys, and face monsters in sealed arenas. Play solo or bring a friend.</p>
          </div>
          <div className="lobby-actions">
            <label htmlFor="name">Your name <span>(optional)</span></label>
            <input id="name" value={name} onChange={e => setName(e.target.value)} maxLength={20} placeholder="Trail name" autoComplete="off" />
            <button className="primary" disabled={status === 'connecting'} onClick={() => connect({ type: 'host', name })}><Users size={19} />{status === 'connecting' ? 'Connecting…' : 'Host a room'}</button>
            <p className="online-chat-note" role="status">{status === 'connecting' ? 'Connecting to the room server. The first connection after inactivity can take about a minute.' : 'Online rooms include text and voice chat.'}</p>
            <form onSubmit={join} className="join-form">
              <label htmlFor="code">Friend’s room code</label>
              <div>
                <input id="code" value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4))} maxLength={4} placeholder="4-character code" autoComplete="off" spellCheck={false} />
                <button className="secondary" disabled={code.length !== 4 || status === 'connecting'}>Join</button>
              </div>
            </form>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="secondary solo-button" onClick={() => localPlay('solo')}><Compass size={19} /> Solo Adventure</button>
            <button className="text-button" onClick={() => localPlay('local')}>Local co-op on this device</button>
          </div>
        </section>
        <section className="lobby-scene" aria-label="Fernwake Ruins preview">
          <ExpeditionCanvas run={preview} names={nameRef} slot={null} preview />
          <div className="scene-top"><span><Users size={15} /> 2-player co-op</span></div>
          <div className="scene-caption">
            <span>THE FIRST ASCENT</span>
            <h2>Fernwake Ruins</h2>
          </div>
        </section>
      </div>
    </main>
  );

  const mySlot = local ? active : session.slot;
  function touchButton(key: keyof typeof touchKeys) {
    const [Icon, label] = touchKeys[key];
    function stop(id: number) {
      touch.current.delete(id);
      refreshControls();
    }
    return <button type="button" key={key} className={'glass touch-' + key} aria-label={label} onPointerDown={event => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      touch.current.set(event.pointerId, key);
      refreshControls();
    }} onPointerUp={event => stop(event.pointerId)} onPointerCancel={event => stop(event.pointerId)} onLostPointerCapture={event => stop(event.pointerId)}>
      <Icon size={19} aria-hidden="true" />
      {key === 'jump' && <span>Jump</span>}
    </button>;
  }

  return (
    <main className="game" onContextMenu={event => {
      if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
    }}>
      <ExpeditionCanvas run={live} names={nameRef} slot={mySlot} motion={offline ? undefined : roomMotion} />
      {session.mode === 'online' && <audio ref={audio} autoPlay playsInline />}
      <div className="game-hud">
        <header className="game-top">
          <div className="game-controls">
            <button className="glass" onClick={leave}>Lobby</button>
            {session.mode === 'online' && <button className="glass" onClick={() => void copyInvite()} aria-label={'Copy invite for room ' + session.code}><Copy size={15} /> {copied ? 'Copied' : session.code}</button>}
          </div>
          <div className="zone">{solo ? <Compass size={16} /> : <Link2 size={16} />}<span><span className="zone-name">{hud.zone}</span>{hud.stage > 0 ? <small>Trail {hud.stage} · Endless ascent</small> : solo && <small>Solo Adventure</small>}</span></div>
          <div className="game-controls">
            {!waiting && <button className="glass icon-button" aria-label="Return to checkpoint" title="Return to checkpoint" onClick={reset}><RotateCcw size={18} /></button>}
            <button className="glass icon-button" aria-label="Controls and help" onClick={() => setHelp(true)}><CircleHelp size={19} /></button>
          </div>
        </header>
        <div className="game-status">
          <div className="glass stats">
            <div className="hearts" aria-label={hud.hearts + ' of ' + MAX_HEARTS + ' hearts'}>{Array.from({ length: MAX_HEARTS }, (_, index) => <Heart key={index} size={18} fill={index < hud.hearts ? 'currentColor' : 'none'} />)}</div>
            <span title="Trail gems collected" aria-label={hud.gems + ' trail gems collected'}><Gem size={17} /> {hud.gems}</span>
            <span title="Gates opened" aria-label={hud.gates + ' gates opened'}><Link2 size={17} /> {hud.gates}</span>
          </div>
          <button ref={chatToggle} className={'glass chat-toggle' + (offline ? ' offline-chat-toggle' : '')}
            aria-label={(unread ? 'Room chat, unread messages' : 'Open room chat') + (voiceStatus === 'connected' ? (micMuted ? ', microphone muted' : ', microphone active') : '')}
            onClick={() => toggleChat(true)}>
            <MessageCircle size={17} aria-hidden="true" /> <span className="chat-label">Chat</span>{unread && <i aria-hidden="true" />}
            {voiceStatus === 'connected' && (micMuted ? <MicOff size={14} aria-hidden="true" /> : <Mic className="mic-live" size={14} aria-hidden="true" />)}
          </button>
          {!waiting && <div className="glass objective" role="status">{hud.objective}
            {hud.progress && <span>{hud.progress}</span>}
            {hud.keyStatus && <span>{hud.keyStatus}</span>}
            {hud.boss && <span>{hud.boss.name} {hud.boss.hp}/{hud.boss.maxHp}</span>}
            {hud.boss?.power != null && <span>Power {hud.boss.power}%</span>}
          </div>}
        </div>
      </div>
      {hud.reaction && !waiting && !help && (
        <div className="reaction" role="status" key={hud.reaction.until}>
          <Sparkles size={17} aria-hidden="true" />
          {reactions[hud.reaction.kind]}
        </div>
      )}
      {!waiting && !help && !chatOpen && <div className="game-bottom">
        <div className="glass keyboard">
          {local ? <><b>A D</b> move <b>Space</b> jump <b>E</b> brace <b>Q</b> swap <span>·</span> <b>Arrows + ↓</b> second climber</>
            : <><b>A D</b> move <b>Space</b> jump <b>E</b> brace</>}
        </div>
        <div className="touch-controls" aria-label="Touch controls">
          <div className="touch-pad">{(['up', 'left', 'brace', 'right', 'down'] as const).map(touchButton)}</div>
          <div className="touch-actions">
            {touchButton('jump')}
            {local && <button className="glass touch-swap" onClick={() => setActive(index => index === 0 ? 1 : 0)}>Swap</button>}
          </div>
        </div>
      </div>}

      {session.mode === 'online' && chatOpen && <RoomChat messages={messages} me={session.slot} connected={!waiting}
        voiceStatus={voiceStatus} voiceError={voiceError} micMuted={micMuted} audioBlocked={audioBlocked}
        onSend={text => send({ type: 'chat', text })} onVoice={toggleVoice}
        onMute={() => { voice.mute(!micMuted); setMicMuted(!micMuted); }}
        onPlayAudio={playAudio} onClose={() => toggleChat(false)} />}
      {offline && chatOpen && <div className="chat-overlay">
        <section className="dialog" role="dialog" aria-modal="true" aria-label="Room chat">
          <button className="close secondary" autoFocus aria-label="Close room chat" onClick={() => toggleChat(false)}><X size={20} /></button>
          <MessageCircle className="dialog-icon" size={26} aria-hidden="true" />
          <h2>Room chat</h2>
          <p>Text and voice chat are available in online rooms. Host a room or join your partner with a room code.</p>
          <button className="primary" onClick={leave}>Go to online lobby</button>
        </section>
      </div>}

      {waiting && !help && <div className="overlay">
        <section className="dialog" aria-label="Multiplayer room">
          <Users className="dialog-icon" size={27} />
          <h2>{status === 'reconnecting' ? 'Reconnecting…' : 'Waiting for your partner'}</h2>
          <p>{status === 'reconnecting' ? 'Your climb is paused while your connection returns.' : 'Send your friend the invite. The climb starts when both players are here.'}</p>
          <div className="room-code" aria-label={'Room code ' + session.code}>{session.code}</div>
          <button className="primary" onClick={() => void copyInvite()}><Copy size={18} /> {copied ? 'Invite copied' : 'Copy invite link'}</button>
        </section>
      </div>}
      {help && <div className="overlay">
        <section className="dialog" role="dialog" aria-modal="true" aria-label="How to climb">
          <button className="close secondary" autoFocus aria-label="Close help" onClick={() => setHelp(false)}><X size={20} /></button>
          <h2>How to climb</h2>
          {!waiting && <p className="mobile-objective">{[hud.objective, hud.progress, hud.keyStatus].filter(Boolean).join(' · ')}</p>}
          <p>Move with A and D or the arrow keys. Jump with Space or Up. Hold E or Down on solid ground to brace.</p>
          <p>In water, use W/S or Up/Down to change depth. On touch screens, use the left pad. Hold the jump button to swim faster.</p>
          {local && <p>On a shared keyboard, the arrow keys control the second climber. Press Q or tap Swap to switch who you control.</p>}
          <p>{solo ? 'Hold E, Down, or the shield button near a wisp to calm it with your lantern. Puzzle switches stay lit as you explore.' : 'Get on either side of a wisp and let your chain pass through it to make a friend. Watch for the flashing exclamation mark before it lunges.'}</p>
          <p>{solo ? 'Visit lanterns for checkpoints and a refill of hearts. Walk past each beacon to discover another trail.' : 'Reach lanterns together to save a checkpoint and refill your shared hearts. Walk together past each beacon to discover another trail.'}</p>
          <p>Jump from a spring flower to reach drifting gems above the trail.</p>
          <p>Look for gold flickers to find gate keys. Hold Brace to choose a math answer or strike a monster while it recovers.</p>
          <button className="primary" onClick={() => setHelp(false)}>Back to the climb</button>
        </section>
      </div>}
    </main>
  );
}

