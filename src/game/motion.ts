import { neutral, predictPlayer, STEP_RATE } from './expedition';
import type { Controls, PlayerIndex, Run } from './expedition';

const ticksPerMs = STEP_RATE / 1000;
const delayTicks = 35 * ticksPerMs;
const maxRemoteLead = 2;
const maxPredictionTicks = 12;
type InputEvent = { sequence: number; controls: Controls; at: number };
type Player = Run['players'][number];
type Offset = { x: number; y: number };

function blendPlayer(player: Player, next: Player, blend: number): Player {
  return { ...player, x: player.x + (next.x - player.x) * blend, y: player.y + (next.y - player.y) * blend,
    vx: player.vx + (next.vx - player.vx) * blend, vy: player.vy + (next.vy - player.vy) * blend };
}

function reconcile(offset: Offset, before?: Player, after?: Player): Offset {
  return before && after ? { x: offset.x + before.x - after.x, y: offset.y + before.y - after.y } : { x: 0, y: 0 };
}

function smoothCorrection(player: Player, offset: Offset, elapsed: number, duration: number): Player {
  const distance = Math.hypot(offset.x, offset.y);
  // Bound the catch-up speed so even a large correction never snaps in one frame.
  const fraction = distance ? Math.min(1 - Math.exp(-elapsed / duration), elapsed * 0.65 / distance) : 0;
  offset.x *= 1 - fraction;
  offset.y *= 1 - fraction;
  return { ...player, x: player.x + offset.x, y: player.y + offset.y };
}

export class RoomMotion {
  private frames: Run[] = [];
  private receivedAt = 0;
  private drawnAt = 0;
  private playbackTick = 0;
  private clockOffset = 0;
  private sequence = 0;
  private pending: InputEvent[] = [];
  private confirmed = neutral();
  private slot: PlayerIndex = 0;
  private predicting = false;
  private snapshot?: Run;
  private localCorrection: Offset = { x: 0, y: 0 };
  private partnerCorrection: Offset = { x: 0, y: 0 };

  clear(slot: PlayerIndex = 0) {
    this.frames = [];
    this.slot = slot;
    this.sequence = 0;
    this.pending = [];
    this.confirmed = neutral();
    this.predicting = false;
    this.snapshot = undefined;
    this.localCorrection = { x: 0, y: 0 };
    this.partnerCorrection = { x: 0, y: 0 };
  }

  input(controls: Controls, now: number) {
    const sequence = ++this.sequence;
    this.pending.push({ sequence, controls, at: now });
    if (this.pending.length > 32) this.pending.shift();
    return sequence;
  }

  push(run: Run, now: number, acknowledgements?: [number, number], playing = false) {
    const latest = this.frames.at(-1);
    const offset = run.tick - now * ticksPerMs;
    const discontinuity = !latest || latest.seed !== run.seed || latest.resets !== run.resets || latest.tick > run.tick;
    const stalled = !!latest && run.tick - this.playbackTick > STEP_RATE / 4;
    const previous = !discontinuity && this.predicting ? this.project(now) : undefined;
    const partner = (1 - this.slot) as PlayerIndex;
    const beforePartner = !discontinuity && latest && this.remotePlayer(partner, this.playbackTick);
    this.predicting = playing && acknowledgements !== undefined;
    if (acknowledgements) {
      const sequence = acknowledgements[this.slot];
      while (this.pending.length && this.pending[0].sequence <= sequence) this.confirmed = this.pending.shift()!.controls;
      if (!playing) {
        this.pending = [];
        this.confirmed = neutral();
      }
    }
    this.snapshot = run;
    if (discontinuity || stalled) {
      this.frames = [run];
      this.playbackTick = run.tick - delayTicks;
      this.drawnAt = now;
      this.clockOffset = offset;
    } else if (latest.tick === run.tick) {
      this.frames[this.frames.length - 1] = run;
      if (!this.predicting) {
        this.localCorrection = { x: 0, y: 0 };
        this.partnerCorrection = { x: 0, y: 0 };
      }
      return;
    } else {
      this.frames.push(run);
      if (this.frames.length > 24) this.frames.shift();
      // Late packets should not slow the clock; slowly track sustained changes.
      this.clockOffset += (offset - this.clockOffset) * (offset > this.clockOffset ? 0.18 : 0.035);
    }
    this.receivedAt = now;
    this.localCorrection = reconcile(this.localCorrection, previous, this.predicting ? this.project(now) : undefined);
    this.partnerCorrection = reconcile(this.partnerCorrection, beforePartner || undefined, this.remotePlayer(partner, this.playbackTick));
  }

  private project(now: number) {
    const snapshot = this.snapshot!;
    const [first, second] = snapshot.players;
    const run: Run = { ...snapshot, players: second ? [{ ...first }, { ...second }] : [{ ...first }] };
    const elapsedTicks = Math.max(0, (now - this.receivedAt) * ticksPerMs);
    const lead = Math.min(maxPredictionTicks, elapsedTicks + 1.5);
    const steps = Math.ceil(lead);
    let controls = this.confirmed;
    let index = 0;
    const oldestTick = now - (steps - 1) / ticksPerMs;
    while (index + 1 < this.pending.length && this.pending[index + 1].at < oldestTick) index++;
    for (let tick = 0; tick < steps; tick++) {
      const event = this.pending[index];
      const time = now - (steps - 1 - tick) / ticksPerMs;
      if (event && event.at <= time) {
        controls = event.controls;
        index++;
      }
      const partial = tick === steps - 1 ? lead - tick : 1;
      const before = partial < 1 ? { ...run.players[this.slot]! } : undefined;
      // Re-anchor the remote player before each tick so local speculation cannot drag them along.
      if (second) Object.assign(run.players[1 - this.slot]!, snapshot.players[1 - this.slot]);
      predictPlayer(run, this.slot, controls);
      if (before) return blendPlayer(before, run.players[this.slot]!, partial);
    }
    return run.players[this.slot];
  }

  private remotePlayer(slot: PlayerIndex, tick: number): Player | undefined {
    const newer = this.frames.findIndex(frame => frame.tick > tick);
    if (newer === 0) return this.frames[0].players[slot];
    if (newer > 0) {
      const from = this.frames[newer - 1];
      const to = this.frames[newer];
      const player = from.players[slot];
      const next = to.players[slot];
      return player && next ? blendPlayer(player, next, (tick - from.tick) / (to.tick - from.tick)) : player;
    }
    const latest = this.frames.at(-1);
    const player = latest?.players[slot];
    if (!latest || !player) return;
    const lead = Math.max(0, Math.min(maxRemoteLead, tick - latest.tick));
    return { ...player, x: player.x + player.vx * lead, y: player.y + (player.grounded ? 0 : player.vy * lead) };
  }

  sample(now: number): Run | undefined {
    const latest = this.frames.at(-1);
    if (!latest) return;

    const elapsed = Math.max(0, Math.min(now - this.drawnAt, 100));
    const expectedTick = now * ticksPerMs + this.clockOffset - delayTicks;
    const nextTick = this.playbackTick + elapsed * ticksPerMs;
    const speed = Math.max(0.93, Math.min(1.07, 1 + (expectedTick - nextTick) * 0.035));
    const newestTick = latest.tick + (this.predicting ? maxRemoteLead : 0);
    this.playbackTick = Math.min(newestTick, this.playbackTick + elapsed * ticksPerMs * speed);
    this.drawnAt = now;

    while (this.frames.length > 1 && this.frames[1].tick <= this.playbackTick) this.frames.shift();
    const first = this.remotePlayer(0, this.playbackTick)!;
    const second = this.remotePlayer(1, this.playbackTick);
    const players: Run['players'] = second ? [first, second] : [first];
    if (this.predicting) {
      const local = this.project(now);
      const partner = players[1 - this.slot];
      if (local) players[this.slot] = smoothCorrection(local, this.localCorrection, elapsed, 45);
      if (partner) players[1 - this.slot] = smoothCorrection(partner, this.partnerCorrection, elapsed, 60);
    }
    return { ...latest, players };
  }
}
