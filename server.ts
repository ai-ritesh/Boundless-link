import express from 'express';
import { createServer } from 'node:http';
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { controlNames, neutral, newRun, resetAtCheckpoint, step, STEP_RATE } from './src/game/expedition.js';
import type { Controls, PlayerIndex, Run, ServerMessage } from './src/game/expedition.js';
import { MAX_CHAT_LENGTH, readVoiceSignal } from './src/game/comms.js';

type Member = { name: string; token: string; ws: WebSocket | null; input: Controls; inputSequence: number; pendingInput: { input: Controls; sequence: number }[]; expires: number; voice: boolean; chatAfter: number };
type Room = { code: string; members: [Member | null, Member | null]; run: Run };
const reconnectWindow = 90_000;
const app = express();
const server = createServer(app);
const sockets = new WebSocketServer({ noServer: true, maxPayload: 16_384 });
const rooms = new Map<string, Room>();
const clientOrigins = (process.env.CLIENT_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean);

app.get('/api/health', (_req, res) => res.json({ status: 'ok', roomsCount: rooms.size }));

server.on('upgrade', (request, socket, head) => {
  if (request.url !== '/ws') return;
  const origin = request.headers.origin;
  if (origin && !['http://' + request.headers.host, 'https://' + request.headers.host, ...clientOrigins].includes(origin)) {
    socket.destroy();
    return;
  }
  sockets.handleUpgrade(request, socket, head, ws => sockets.emit('connection', ws));
});

function availableCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code: string;
  do {
    code = Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function names(room: Room): [string | null, string | null] {
  return [room.members[0]?.ws ? room.members[0].name : null, room.members[1]?.ws ? room.members[1].name : null];
}

function send(ws: WebSocket, message: ServerMessage) {
  if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 32_000) ws.send(JSON.stringify(message));
}

function broadcast(room: Room) {
  const message: ServerMessage = { type: 'state', names: names(room), run: room.run,
    inputSequence: [room.members[0]?.inputSequence ?? 0, room.members[1]?.inputSequence ?? 0] };
  const state = JSON.stringify(message);
  for (const member of room.members) {
    const ws = member?.ws;
    if (ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < 4096) ws.send(state);
  }
}

function voicePresence(room: Room) {
  const ready: [boolean, boolean] = [!!room.members[0]?.voice, !!room.members[1]?.voice];
  for (const member of room.members) if (member?.ws) send(member.ws, { type: 'voice-presence', ready });
}

const limits = new WeakMap<WebSocket, { count: number; alive: boolean }>();
sockets.on('connection', ws => {
  let room: Room | undefined;
  let slot: PlayerIndex = 0;
  let member: Member | undefined;
  const limit = { count: 0, alive: true };
  limits.set(ws, limit);
  ws.on('pong', () => { limit.alive = true; });
  ws.on('error', () => ws.terminate());
  const handshake = setTimeout(() => { if (!member) ws.close(); }, 8000);

  const release = (leave: boolean) => {
    if (!room || !member || member.ws !== ws) return;
    member.ws = null;
    member.input = neutral();
    member.pendingInput = [];
    member.voice = false;
    member.expires = Date.now() + reconnectWindow;
    const partner = room.members[1 - slot];
    if (partner) {
      partner.input = neutral();
      partner.pendingInput = [];
    }
    if (leave) room.members[slot] = null;
    broadcast(room);
    voicePresence(room);
  };

  ws.on('close', () => {
    clearTimeout(handshake);
    release(false);
  });

  ws.on('message', data => {
    limit.count++;
    if (limit.count > 100) return void ws.close(1008);
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (member && room) {
      if (member.ws !== ws) return;
      if (msg.type === 'input') {
        const input = neutral();
        for (const key of controlNames) input[key] = msg[key] === true;
        if (!room.members.every(player => player?.ws)) return;
        const previous = member.pendingInput.at(-1)?.sequence ?? member.inputSequence;
        const sequence = msg.sequence === undefined ? previous + 1 : msg.sequence;
        if (typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence <= previous) return;
        if (member.pendingInput.length >= 8) member.pendingInput.pop();
        member.pendingInput.push({ input, sequence });
      }
      if (msg.type === 'chat' && typeof msg.text === 'string' && Date.now() >= member.chatAfter) {
        const text = msg.text.trim().slice(0, MAX_CHAT_LENGTH);
        if (!text) return;
        member.chatAfter = Date.now() + 650;
        const message: ServerMessage = { type: 'chat', message: { id: randomUUID(), from: slot, name: member.name, text } };
        for (const player of room.members) if (player?.ws) send(player.ws, message);
      }
      if (msg.type === 'voice-ready' && member.voice !== (msg.ready === true)) {
        member.voice = msg.ready === true;
        voicePresence(room);
      }
      if (msg.type === 'voice-signal' && member.voice) {
        const partner = room.members[1 - slot];
        const signal = readVoiceSignal(msg.signal);
        if (partner?.ws && partner.voice && signal) send(partner.ws, { type: 'voice-signal', signal });
      }
      if (msg.type === 'reset' && room.members.every(player => player?.ws) && !room.run.invulnerable) resetAtCheckpoint(room.run);
      if (msg.type === 'leave') {
        release(true);
        ws.close();
      }
      return;
    }

    const error = (message: string) => {
      send(ws, { type: 'error', message });
      ws.close();
    };
    if (msg.type === 'host') {
      if (rooms.size >= 400) return error('All rooms are busy. Try again in a moment.');
      const code = availableCode();
      room = { code, members: [null, null], run: newRun() };
      rooms.set(code, room);
    } else if (msg.type === 'join' || msg.type === 'resume') {
      room = rooms.get(typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '');
      if (!room) return error('Room not found. Check the code with your partner.');
      if (msg.type === 'resume') {
        const index = room.members.findIndex(player => player && player.token === msg.token && (player.ws || player.expires > Date.now()));
        if (index === -1) return error('Your seat expired. Join the room again.');
        slot = index as PlayerIndex;
        const returning = room.members[slot]!;
        returning.ws?.close();
        returning.ws = ws;
        returning.input = neutral();
        returning.inputSequence = 0;
        returning.pendingInput = [];
        returning.voice = false;
        member = returning;
      } else {
        const index = room.members.findIndex(player => !player || (!player.ws && player.expires <= Date.now()));
        if (index === -1) return error('Both seats in this room are taken.');
        slot = index as PlayerIndex;
      }
    } else return;

    if (!member) {
      const fallback = slot === 0 ? 'Sol' : 'Luna';
      const name = typeof msg.name === 'string' ? msg.name.trim().slice(0, 20) || fallback : fallback;
      member = { name, token: randomUUID(), ws, input: neutral(), inputSequence: 0, pendingInput: [], expires: 0, voice: false, chatAfter: 0 };
      room.members[slot] = member;
    }
    clearTimeout(handshake);
    send(ws, { type: 'welcome', code: room.code, slot, token: member.token, names: names(room), run: room.run });
    broadcast(room);
    voicePresence(room);
  });
});

let last = performance.now();
let elapsed = 0;
let tick = 0;
const stepTime = 1000 / STEP_RATE;
setInterval(() => {
  const now = performance.now();
  elapsed = Math.min(elapsed + now - last, stepTime * 5);
  last = now;
  const snapshots = new Set<Room>();
  while (elapsed >= stepTime) {
    elapsed -= stepTime;
    tick++;
    for (const room of rooms.values()) {
      const [a, b] = room.members;
      if (a?.ws && b?.ws) {
        const appliedInput = a.pendingInput.length > 0 || b.pendingInput.length > 0;
        for (const member of [a, b]) {
          const next = member.pendingInput.shift();
          if (next) {
            member.input = next.input;
            member.inputSequence = next.sequence;
          }
        }
        step(room.run, [a.input, b.input]);
        if (tick % 2 === 0 || appliedInput || room.run.players.some(player => Math.abs(player.vx) + Math.abs(player.vy) > 0.25)) {
          snapshots.add(room);
        }
      }
      if (tick % STEP_RATE === 0 && room.members.every(member => !member || (!member.ws && member.expires <= Date.now()))) rooms.delete(room.code);
    }
    if (tick % STEP_RATE === 0) {
      for (const ws of sockets.clients) {
        const limit = limits.get(ws)!;
        limit.count = 0;
        if (tick % (15 * STEP_RATE) !== 0) continue;
        if (!limit.alive) ws.terminate();
        else {
          limit.alive = false;
          ws.ping();
        }
      }
    }
  }
  for (const room of snapshots) broadcast(room);
}, 8).unref();

async function start() {
  const builtServer = typeof __filename !== 'undefined' && path.basename(__filename) === 'server.cjs';
  if (process.env.NODE_ENV === 'production' || builtServer) {
    app.use(express.static(path.resolve('dist')));
    app.get('*', (_req, res) => res.sendFile(path.resolve('dist/index.html')));
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true, hmr: { server } }, appType: 'spa' });
    app.use(vite.middlewares);
  }
  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => console.log('Boundless Link is running at http://localhost:' + port));
}

void start();

