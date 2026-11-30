import { bossNames, gemPosition, routeFor, sharksAt, swingAt, titanRunes } from './trail.js';
import type { Platform, Point, Route, WispSpawn } from './trail.js';
import type { ChatMessage, VoiceSignal } from './comms.js';

export const STEP_RATE = 60;
export const CHAIN_SLACK = 182;
export const CHAIN_LIMIT = 246;
export const MAX_HEARTS = 3;
export const CONDUIT_CHARGE_TICKS = 28;
export const PLATE_RADIUS = 37;
export const WISP_LINK_DISTANCE = 94;
export const BELL_WINDOW = 100;
export const SOLO_CALM_RADIUS = 68;
export const SPRING_RADIUS = 25;
export const CRUMBLE_DELAY = 47;
export const CRUMBLE_RETURN = 196;
export const TITAN_CHARGE = 24;
const HALF_WIDTH = 14;

export function routesAround(seed: number, stage: number) {
  const first = Math.max(0, stage - 1);
  return Array.from({ length: stage + 2 - first }, (_, offset) => {
    const index = first + offset;
    return { index, route: routeFor(seed, index) };
  });
}
export type PlayerIndex = 0 | 1;
export type Controls = { left: boolean; right: boolean; up: boolean; down: boolean; jump: boolean; brace: boolean };
export const controlNames = ['left', 'right', 'up', 'down', 'jump', 'brace'] as const;
export const neutral = (): Controls => ({ left: false, right: false, up: false, down: false, jump: false, brace: false });
type Player = { x: number; y: number; vx: number; vy: number; grounded: boolean; braced: boolean; facing: number; coyote: number; jumpBuffer: number; jumpHeld: boolean; swimming: boolean };
type Wisp = { x: number; y: number; direction: number; tell: number; lunge: number; rest: number; active: boolean };
type Reaction = 'tumble' | 'bump' | 'wisp' | 'gate' | 'checkpoint' | 'gem' | 'trail' | 'spring' | 'bloom' | 'key' | 'tryAgain' | 'bossHit' | 'crumble' | 'power';
type Boss = { hp: number; maxHp: number; phase: 'idle' | 'windup' | 'attack' | 'recover'; elapsed: number; x: number; target: number; direction: number; hit: boolean; cycle: number; charge: number; runes: boolean[] };

export type Run = {
  players: [Player] | [Player, Player];
  wisps: Wisp[];
  checkpoint: number;
  gates: boolean[];
  puzzleSolved: boolean[];
  keys: boolean[];
  boss: Boss | null;
  crumbles: (number | null)[];
  occupied: boolean[];
  blooms: boolean[];
  charge: number;
  hearts: number;
  invulnerable: number;
  gems: boolean[];
  resets: number;
  tick: number;
  seed: number;
  stage: number;
  gatesOpened: number;
  gemsFound: number;
  bellRings: ({ player: PlayerIndex; until: number } | null)[];
  reaction: { kind: Reaction; until: number } | null;
};

export type ServerMessage =
  | { type: 'chat'; message: ChatMessage }
  | { type: 'voice-presence'; ready: [boolean, boolean] }
  | { type: 'voice-signal'; signal: VoiceSignal }
  | { type: 'welcome'; code: string; slot: PlayerIndex; token: string; names: [string | null, string | null]; run: Run }
  | { type: 'state'; names: [string | null, string | null]; run: Run; inputSequence?: [number, number] }
  | { type: 'error'; message: string };

function spawn({ x, y }: Point, slot: PlayerIndex): Player {
  return { x: x + slot * 56, y, vx: 0, vy: 0, grounded: true, braced: false, facing: 1, coyote: 0, jumpBuffer: 0, jumpHeld: false, swimming: false };
}

function spawnWisp({ x, y }: WispSpawn): Wisp {
  return { x, y, direction: -1, tell: 0, lunge: 0, rest: 35, active: true };
}

function sectionState(route: Route) {
  return {
    checkpoint: 0, gates: route.gates.map(() => false), occupied: [false, false], blooms: [false, false, false],
    puzzleSolved: route.gates.map(() => false), keys: route.gates.map(() => false), boss: newBoss(route), crumbles: [null, null, null],
    charge: 0, wisps: route.wisps.map(spawnWisp), gems: route.gems.map(() => false),
    bellRings: [null, null],
  };
}

function newBoss(route: Route): Boss | null {
  const arena = route.arena;
  if (!arena) return null;
  const maxHp = arena.kind === 'titan' ? 6 : arena.kind === 'quake' ? 4 : 3;
  return { hp: maxHp, maxHp, phase: 'idle', elapsed: 0, x: (arena.left + arena.right) / 2, target: 0, direction: 1, hit: false,
    cycle: -1, charge: 0, runes: [false, false] };
}

export function newRun(seed = Math.floor(Math.random() * 2 ** 32), solo = false): Run {
  const route = routeFor(seed, 0);
  return {
    ...sectionState(route),
    players: solo ? [spawn(route.checkpoints[0], 0)] : [spawn(route.checkpoints[0], 0), spawn(route.checkpoints[0], 1)],
    seed, stage: 0, hearts: MAX_HEARTS, invulnerable: 0, resets: 0, tick: 0,
    gatesOpened: 0, gemsFound: 0, reaction: null,
  };
}

export function resetAtCheckpoint(run: Run) {
  const route = routeFor(run.seed, run.stage);
  const checkpoint = route.checkpoints[run.checkpoint];
  run.players = run.players.length === 1 ? [spawn(checkpoint, 0)] : [spawn(checkpoint, 0), spawn(checkpoint, 1)];
  run.wisps = run.wisps.map((wisp, index) => wisp.active ? spawnWisp(route.wisps[index]) : wisp);
  run.hearts = MAX_HEARTS;
  run.invulnerable = 75;
  run.occupied = [false, false];
  run.bellRings = [null, null];
  run.charge = 0;
  run.crumbles = [null, null, null];
  if (run.boss?.hp) run.boss = newBoss(route);
  run.resets++;
  react(run, 'tumble');
}

function react(run: Run, kind: Reaction) {
  run.reaction = { kind, until: run.tick + 155 };
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const overlap = (x: number, platform: Platform) => x + HALF_WIDTH - 5 > platform.x && x - HALF_WIDTH + 5 < platform.x + platform.width;

function moveX(player: Player, dx: number, run: Run, route: Route) {
  let next = Math.max(HALF_WIDTH, route.start - 298, player.x + dx);
  if (route.arena && run.boss?.hp) {
    if (!run.keys[0]) next = Math.min(next, route.arena.left - 22);
    else if (run.boss.phase !== 'idle') next = Math.max(next, route.arena.left + 22);
  }
  for (const [i, gate] of route.gates.entries()) {
    if (run.gates[i]) continue;
    const limit = gate.x + (player.x < gate.x ? -24 : 24);
    next = player.x < gate.x ? Math.min(next, limit) : Math.max(next, limit);
  }
  if (next !== player.x + dx) player.vx = 0;
  player.x = next;
}

export function crumbleAge(run: Run, platform: Platform) {
  const started = platform.crumble === undefined ? null : run.crumbles[platform.crumble];
  return started == null ? -1 : run.tick - started;
}

function moveY(player: Player, dy: number, routes: Route[], run: Run, active: Route) {
  const next = player.y + dy;
  player.grounded = false;
  if (dy >= 0) {
    let floor = Infinity;
    for (const route of routes) for (const platform of route.platforms) {
      if (route === active && crumbleAge(run, platform) >= CRUMBLE_DELAY) continue;
      if (player.y <= platform.y && next >= platform.y && overlap(player.x, platform)) floor = Math.min(floor, platform.y);
    }
    if (floor < Infinity) {
      player.y = floor;
      if (player.vy > 0) player.vy = 0;
      player.grounded = true;
      return;
    }
  }
  player.y = next;
}

function movePlayer(player: Player, input: Controls, run: Run, route: Route, nearby: Route[]) {
  const direction = Number(input.right) - Number(input.left);
  const water = route.water;
  if (water && player.x >= water.left && player.x < water.right && player.y >= water.y - 10) {
    player.swimming = true;
    player.grounded = false;
    player.braced = false;
    player.coyote = 0;
    player.jumpBuffer = 0;
    player.jumpHeld = input.jump;
    if (direction) player.facing = direction;
    const rise = input.up || input.jump;
    player.vx += ((direction || (input.jump ? player.facing : 0)) * (input.jump ? 7.2 : 4.6) - player.vx) * 0.22;
    player.vy += ((input.down ? 4.3 : rise ? -4.4 : 0) - player.vy) * 0.22;
    moveX(player, player.vx, run, route);
    if (player.x < water.left || player.x >= water.right) {
      player.y = water.y - 13;
      player.vy = -4;
      player.swimming = false;
    } else {
      player.y = clamp(player.y + player.vy, water.y + 31, water.y + 154);
    }
    return;
  }
  player.swimming = false;
  player.coyote = player.grounded ? 10 : Math.max(0, player.coyote - 1);
  player.jumpBuffer = input.jump && !player.jumpHeld ? 11 : Math.max(0, player.jumpBuffer - 1);
  player.jumpHeld = input.jump;
  player.braced = input.brace && player.grounded;
  if (direction && !player.braced) player.facing = direction;
  player.vx += ((player.braced ? 0 : direction * 5.7) - player.vx) * (player.braced ? 0.75 : 0.26);
  if (player.jumpBuffer && player.coyote && !player.braced) {
    const spring = player.grounded && nearby.some(({ platforms }) => platforms.some(platform =>
      platform.spring !== undefined && platform.y === player.y && Math.abs(platform.spring - player.x) <= SPRING_RADIUS,
    ));
    player.vy = spring ? -17 : -13.4;
    if (spring) react(run, 'spring');
    player.coyote = 0;
    player.jumpBuffer = 0;
  }
  player.vy = Math.min(17, player.vy + 0.52);
  moveX(player, player.vx, run, route);
  moveY(player, player.vy, nearby, run, route);
  player.braced &&= player.grounded;
}

function applyChain(run: Run, route: Route, nearby: Route[]) {
  const [a, b] = run.players;
  if (!b) return;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= CHAIN_SLACK) return;
  const pull = Math.min(2.8, (distance - CHAIN_SLACK) * 0.054);
  const nx = dx / distance;
  const ny = dy / distance;
  const weight = (player: Player) => player.braced ? 0 : player.grounded ? 0.42 : 1;
  const total = weight(a) + weight(b);
  if (!total) return;
  for (const [index, player] of run.players.entries()) {
    const share = weight(player) / total * (index === 0 ? 1 : -1);
    if (!share) continue;
    player.vx += nx * pull * share;
    if (!player.grounded) player.vy += ny * pull * share;
    const correction = Math.max(0, distance - CHAIN_LIMIT);
    if (!correction) continue;
    moveX(player, nx * correction * share, run, route);
    if (!player.grounded) moveY(player, ny * correction * share, nearby, run, route);
  }
}

function chainHits(run: Run, x: number, y: number) {
  const [a, b] = run.players;
  if (!b) return a.braced && Math.hypot(a.x - x, a.y - 22 - y) <= SOLO_CALM_RADIUS;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  if (length < WISP_LINK_DISTANCE ** 2) return false;
  const t = ((x - a.x) * dx + (y - a.y + 22) * dy) / length;
  return t > 0.08 && t < 0.92 && Math.hypot(x - a.x - t * dx, y - a.y + 22 - t * dy) <= 29;
}

function moveWisps(run: Run, route: Route) {
  run.wisps.forEach((wisp, index) => {
    if (!wisp.active) return;
    const { min, max } = route.wisps[index];
    const nearest = run.players.reduce((a, b) => Math.abs(a.x - wisp.x) < Math.abs(b.x - wisp.x) ? a : b);
    const nearby = Math.abs(nearest.x - wisp.x) < 112 && Math.abs(nearest.y - wisp.y) < 55;
    if (wisp.tell > 0) {
      wisp.tell--;
      if (!wisp.tell) wisp.lunge = 18;
    } else if (wisp.lunge > 0) {
      wisp.x += wisp.direction * 3.9;
      wisp.lunge--;
      if (!wisp.lunge) wisp.rest = 75;
    } else {
      wisp.rest = Math.max(0, wisp.rest - 1);
      if (!wisp.rest && nearby) {
        wisp.tell = 39;
        wisp.direction = Math.sign(nearest.x - wisp.x) || 1;
      } else {
        if (wisp.x <= min) wisp.direction = 1;
        if (wisp.x >= max) wisp.direction = -1;
        wisp.x += wisp.direction * 0.85;
      }
    }
    wisp.x = clamp(wisp.x, min, max);
    if (chainHits(run, wisp.x, wisp.y - 24)) {
      wisp.active = false;
      react(run, 'wisp');
      return;
    }
    if (run.invulnerable || !wisp.lunge) return;
    const hit = run.players.find(player => !player.braced && Math.abs(player.x - wisp.x) < 28 && Math.abs(player.y - wisp.y) < 38);
    if (!hit) return;
    hit.vx = wisp.direction * 6;
    hit.vy = -4;
    run.hearts--;
    run.invulnerable = 115;
    react(run, 'bump');
  });
}

function updateGate(run: Run, route: Route) {
  const index = run.gates.indexOf(false);
  if (index < 0) return;
  const gate = route.gates[index];
  const key = gate.key;
  if (key && !run.keys[index] && run.players.some(p => Math.hypot(p.x - key.x, p.y - 23 - key.y) <= 30)) {
    run.keys[index] = true;
    react(run, 'key');
  }
  const solo = run.players.length === 1;
  let solved = run.puzzleSolved[index];
  if (!solved) switch (gate.kind) {
    case 'plates':
    case 'conduit': {
      const height = gate.kind === 'plates' ? 0 : 22;
      run.occupied = gate.targets.map((target, i) =>
        (solo && run.occupied[i]) || run.players.some(p => p.grounded && Math.abs(p.x - target.x) <= PLATE_RADIUS && Math.abs(p.y - height - target.y) < 8),
      );
      const both = run.occupied.every(Boolean);
      if (gate.kind === 'conduit') {
        run.charge = both ? Math.min(CONDUIT_CHARGE_TICKS, run.charge + 1) : Math.max(0, run.charge - 1);
      }
      solved = gate.kind === 'plates' ? both : run.charge === CONDUIT_CHARGE_TICKS;
      break;
    }
    case 'bells': {
      run.bellRings = gate.targets.map((target, i) => {
        const player = run.players.findIndex(p => !p.grounded && p.vy < 0 && Math.abs(p.x - target.x) <= 37 && Math.abs(p.y - 26 - target.y) < 22);
        if (player !== -1) return { player: player as PlayerIndex, until: solo ? Number.MAX_SAFE_INTEGER : run.tick + BELL_WINDOW };
        const last = run.bellRings[i];
        return last && last.until > run.tick ? last : null;
      });
      const [left, right] = run.bellRings;
      solved = !!(left && right && (solo || left.player !== right.player));
      break;
    }
    case 'wisps':
      solved = gate.wisps.every(i => !run.wisps[i].active);
      break;
    case 'blooms':
      run.blooms = gate.targets.map((target, i) => {
        if (run.blooms[i]) return true;
        const touched = run.players.some(p => Math.hypot(p.x - target.x, p.y - 23 - target.y) <= 32);
        if (touched) react(run, 'bloom');
        return touched;
      });
      solved = run.blooms.every(Boolean);
      break;
    case 'math': {
      const choices = gate.targets.map(target => run.players.some(p => p.braced && Math.abs(p.x - target.x) < 32 && p.y === target.y));
      solved = choices[gate.math!.answer];
      if (!solved && choices.some(Boolean) && (run.reaction?.kind !== 'tryAgain' || run.reaction.until <= run.tick)) react(run, 'tryAgain');
      break;
    }
    case 'arena':
      solved = run.boss?.hp === 0;
      break;
  }
  run.puzzleSolved[index] = solved;
  if (!solved || (key && !run.keys[index])) return;
  run.gates[index] = true;
  run.gatesOpened++;
  run.occupied = [false, false];
  if (route.arena?.kind !== 'titan') react(run, 'gate');
}

export function bossAttack(arena: NonNullable<Route['arena']>, boss: Boss) {
  return arena.kind === 'titan' ? (['storm', 'quake', 'charger'] as const)[Math.max(0, boss.cycle) % 3] : arena.kind;
}

function updateRoad(run: Run, route: Route) {
  for (const platform of route.platforms) {
    if (platform.crumble === undefined) continue;
    const age = crumbleAge(run, platform);
    if (age >= CRUMBLE_RETURN) run.crumbles[platform.crumble] = null;
    if (age < 0 && run.players.some(p => p.grounded && p.y === platform.y && overlap(p.x, platform))) {
      run.crumbles[platform.crumble] = run.tick;
      react(run, 'crumble');
    }
  }
  for (const hazard of route.hazards ?? []) {
    const swing = swingAt(hazard, run.tick);
    if (hazard.kind === 'blade') {
      for (const player of run.players) {
        if (!player.braced && Math.abs(player.x - swing.x) < 112 && Math.abs(player.y - hazard.y) < 135) {
          player.vx = clamp(player.vx + swing.wind * 0.43, -8, 8);
        }
      }
    }
    if (run.invulnerable) continue;
    if (run.players.some(p => Math.hypot(p.x - swing.x, p.y - 18 - swing.y) < (hazard.kind === 'fire' ? 46 : 37))) {
      run.hearts--;
      run.invulnerable = 85;
      react(run, 'bump');
    }
  }
  if (!route.water || run.invulnerable) return;
  const sharks = sharksAt(route.water, run.tick);
  if (sharks.some(shark => shark.attack && run.players.some(p =>
    p.swimming && Math.abs(p.x - shark.x) < 38 && Math.abs(p.y - 14 - shark.y) < 21,
  ))) {
    run.hearts--;
    run.invulnerable = 85;
    react(run, 'bump');
  }
}

function updateBoss(run: Run, arena: Route['arena']) {
  const boss = run.boss;
  if (!arena || !boss?.hp) return;
  const { left, right, kind, y } = arena;
  const titan = kind === 'titan';
  const windup = () => {
    const targets = run.players;
    const target = targets[Math.floor(run.tick / 59) % targets.length];
    boss.target = target.x;
    boss.direction = Math.sign(target.x - boss.x) || 1;
    boss.phase = 'windup';
    boss.cycle++;
    boss.elapsed = 0;
  };
  if (boss.phase === 'idle') {
    if (run.keys[0] && run.players.every(p => p.x >= left + 28)) windup();
    return;
  }
  const attack = bossAttack(arena, boss);
  boss.elapsed++;
  if (boss.phase === 'windup' && boss.elapsed >= (titan ? (boss.hp > 3 ? 65 : 50) : attack === 'quake' ? 58 : 49)) {
    boss.phase = 'attack';
    boss.elapsed = 0;
  }
  if (boss.phase === 'attack') {
    if (attack === 'charger' && !titan) boss.x = clamp(boss.x + boss.direction * 10, left + 45, right - 50);
    const hit = run.players.some(p => {
      if (attack === 'storm') return Math.abs(p.x - boss.target) < (titan ? 58 : 45);
      if (attack === 'quake') return p.y > y - 38 && Math.abs(Math.abs(p.x - boss.x) - boss.elapsed * 9) < 32;
      if (titan) return p.y > y - 58 && Math.abs(p.x - (left + boss.elapsed * 13)) < 45;
      return p.y > y - 64 && Math.abs(p.x - boss.x) < 44;
    });
    if (hit && !run.invulnerable) {
      run.hearts--;
      run.invulnerable = 85;
      react(run, 'bump');
    }
    if (boss.elapsed >= (attack === 'storm' ? 22 : 35)) {
      boss.phase = 'recover';
      boss.elapsed = 0;
      boss.hit = false;
      boss.charge = 0;
      boss.runes = [false, false];
    }
  }
  if (boss.phase === 'recover') {
    if (titan && !boss.hit) {
      const solo = run.players.length === 1;
      boss.runes = titanRunes(arena).map((x, i) =>
        (solo && boss.runes[i]) || run.players.some(p => p.braced && Math.abs(p.x - x) < 37 && p.y === y),
      );
      boss.charge = boss.runes.every(Boolean) ? boss.charge + 1 : Math.max(0, boss.charge - 2);
      if (boss.charge >= TITAN_CHARGE) {
        boss.hp--;
        boss.hit = true;
        react(run, 'power');
      }
    } else if (!titan && !boss.hit && run.players.some(p => p.braced && Math.abs(p.x - boss.x) < 90 && Math.abs(p.y - y) < 45)) {
      boss.hp--;
      boss.hit = true;
      react(run, 'bossHit');
    }
    if (boss.hp && boss.elapsed >= (titan ? 190 : 128)) windup();
  }
}

export function step(run: Run, controls: [Controls, Controls]) {
  const route = routeFor(run.seed, run.stage);
  const nearby = routesAround(run.seed, run.stage).map(entry => entry.route);
  run.tick++;
  run.invulnerable = Math.max(0, run.invulnerable - 1);
  run.players.forEach((player, i) => movePlayer(player, controls[i], run, route, nearby));
  applyChain(run, route, nearby);
  updateRoad(run, route);
  moveWisps(run, route);
  updateBoss(run, route.arena);
  const fallLine = route.checkpoints[run.checkpoint].y + 300;
  if (run.hearts <= 0 || run.players.some(p => p.y > fallLine)) {
    resetAtCheckpoint(run);
    return;
  }

  updateGate(run, route);
  route.checkpoints.forEach((checkpoint, index) => {
    if (index > run.checkpoint && (checkpoint.after < 0 || run.gates[checkpoint.after]) && run.players.every(p => p.grounded && Math.abs(p.x - (checkpoint.x + 27)) < 95 && p.y === checkpoint.y)) {
      run.checkpoint = index;
      run.hearts = MAX_HEARTS;
      react(run, 'checkpoint');
    }
  });
  route.gems.forEach((gem, index) => {
    if (run.gems[index]) return;
    const position = gemPosition(gem, run.tick);
    if (!run.players.some(p => Math.hypot(p.x - position.x, p.y - 22 - position.y) < 33)) return;
    run.gems[index] = true;
    run.gemsFound++;
    react(run, 'gem');
  });

  // Keep only the active chapter's progress once every climber reaches the beacon.
  const beaconHeight = route.gates[route.gates.length - 1].y;
  if (run.gates.every(Boolean) && run.players.every(p => p.x >= route.end - 100 && p.y === beaconHeight && p.grounded)) {
    run.stage++;
    Object.assign(run, sectionState(routeFor(run.seed, run.stage)));
    run.hearts = MAX_HEARTS;
    react(run, 'trail');
  }
}

// Predict movement only. Gates, damage, checkpoints, and puzzle progress come from the server.
export function predictPlayer(run: Run, slot: PlayerIndex, controls: Controls) {
  const route = routeFor(run.seed, run.stage);
  const nearby = routesAround(run.seed, run.stage).map(entry => entry.route);
  const player = run.players[slot];
  if (!player) return;
  run.tick++;
  movePlayer(player, controls, run, route, nearby);
  applyChain(run, route, nearby);
}

export function objective(run: Run) {
  const activeRoute = routeFor(run.seed, run.stage);
  const gateIndex = run.gates.indexOf(false);
  const activeGate = activeRoute.gates[gateIndex];
  const water = activeRoute.water;
  if (water && run.players.some(p => p.x >= water.left - 60 && p.x < water.right)) {
    return 'Change depth to dodge the sharks. Hold Jump for a swim boost.';
  }
  const bridge = activeRoute.platforms.find(p => p.crumble === 0);
  if (bridge && run.players.some(p => p.x > bridge.x - 105 && p.x < bridge.x + 484)) {
    return 'Keep moving. Cracked road tiles fall soon after you land.';
  }
  if (activeRoute.arena && activeGate?.kind === 'arena') {
    if (!run.keys[gateIndex]) return 'Find the arena key among the broken islands before the cage.';
    const boss = run.boss!;
    if (boss.phase === 'idle') return 'Enter the cage to face ' + bossNames[activeRoute.arena.kind] + '. The door locks behind you.';
    if (activeRoute.arena.kind === 'titan') {
      if (boss.phase === 'recover') return run.players.length === 1
        ? 'Hold Brace on each rune in turn to unleash your superpower.'
        : 'Stand on separate runes and hold Brace together to unleash your superpower.';
      switch (bossAttack(activeRoute.arena, boss)) {
        case 'storm': return 'Titan attack: escape the glowing lightning lane.';
        case 'quake': return 'Titan attack: jump over its twin shockwaves.';
        case 'charger': return 'Titan attack: jump over the sweeping fire wave.';
      }
    }
    if (boss.phase === 'recover') return 'Now! Get close and hold Brace to strike with your lantern.';
    if (activeRoute.arena.kind === 'storm') return 'Nimbus Owl marks the floor. Move out of the lightning lane.';
    if (activeRoute.arena.kind === 'quake') return 'Pebble Golem sends out a shockwave. Jump over it.';
    return 'Brambleback charges across the floor. Jump over its dash.';
  }
  if (activeGate?.key && run.puzzleSolved[gateIndex] && !run.keys[gateIndex]) {
    return 'Puzzle solved. Search the ledges for a flicker of gold and collect the key.';
  }
  if (activeGate?.kind === 'math' && run.players.some(p => p.x >= activeRoute.start + 720)) {
    return 'Solve ' + activeGate.math!.question + '. Hold Brace on the correct number.';
  }
  if (run.players.length === 1) {
    const route = routeFor(run.seed, run.stage);
    const gate = route.gates[run.gates.indexOf(false)];
    if (!gate) return 'Walk past the beacon to discover the next trail.';
    if (!run.stage && run.gates[0] && !run.checkpoint) return 'Stop by the lantern to light a checkpoint.';
    if (run.players[0].x < (run.stage ? route.start + 700 : gate.kind === 'conduit' ? 1570 : gate.kind === 'wisps' ? 2875 : 0)) {
      return 'Cross the gaps and look for trail gems on the higher ledges.';
    }
    switch (gate.kind) {
      case 'plates': return 'Step on both glowing plates in any order. One is up on the ledge.';
      case 'conduit': return 'Visit both pylons. Each stays lit after you step on it.';
      case 'bells': return 'Jump beneath each bell to ring it. Take them one at a time.';
      case 'wisps': return 'Hold Brace near each wisp to calm it with your lantern.';
      case 'blooms': return 'Jump into all three floating flower buds to open the gate.';
      case 'math': return 'Cross the broken road to reach the number vault.';
    }
  }
  if (!run.stage) {
    if (!run.gates[0]) return 'Stand on both glowing plates to open the first gate.';
    if (run.checkpoint === 0) return 'Meet at the lantern together to light a checkpoint.';
    if (!run.gates[1]) return run.players.some(p => p.x >= 1570)
      ? 'Take one glowing pylon each and hold still until the gate opens.'
      : 'Cross the gaps together. Hold Brace on solid ground if your partner slips.';
    if (!run.gates[2]) return run.players.some(p => p.x > 2875)
      ? 'Get on opposite sides of each wisp so your chain can calm them down.'
      : 'Light the lantern together, then jump across the next two gaps.';
    return 'Walk past the summit beacon together to find more trail.';
  }
  const route = routeFor(run.seed, run.stage);
  if (run.gates[0]) return 'Reach the next beacon together. The trail keeps going.';
  if (run.players.some(p => p.x < route.start + 700)) return 'Cross the floating islands together. Gems are optional.';
  switch (route.gates[0].kind) {
    case 'bells': return 'Take one bell each. Jump beneath both bells within a moment of each other.';
    case 'plates': return 'Stand on both glowing plates together. One is up on the ledge.';
    case 'conduit': return 'Take one glowing pylon each and hold still until the gate opens.';
    case 'wisps': return 'Stretch your chain around both wisps to make friends.';
    case 'blooms': return 'Jump into all three floating flower buds to open the gate.';
    case 'math': return 'Cross the broken road to reach the number vault.';
  }
}
