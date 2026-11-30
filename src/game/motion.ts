import { neutral, predictPlayer, STEP_RATE } from './expedition';
import type { Controls, PlayerIndex, Run } from './expedition';

const ticksPerMs = STEP_RATE / 1000;
const delayTicks = 50 * ticksPerMs;
const maxPredictionTicks = 12;
type InputEvent = { sequence: number; controls: Controls; at: number };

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
  private correction = { x: 0, y: 0 };

  clear(slot: PlayerIndex = 0) {
    this.frames = [];
    this.slot = slot;
    this.sequence = 0;
    this.pending = [];
    this.confirmed = neutral();
    this.predicting = false;
    this.snapshot = undefined;
    this.correction = { x: 0, y: 0 };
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
    const discontinuity = !latest || latest.seed !== run.seed || latest.resets !== run.resets || latest.stage !== run.stage ||
      latest.tick > run.tick || now - this.receivedAt > 1000;
    const previous = !discontinuity && this.predicting ? this.project(now) : undefined;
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
    if (discontinuity) {
      this.frames = [run];
      this.playbackTick = run.tick - delayTicks;
      this.drawnAt = now;
      this.clockOffset = offset;
    } else if (latest.tick === run.tick) {
      this.frames[this.frames.length - 1] = run;
      if (!this.predicting) this.correction = { x: 0, y: 0 };
      return;
    } else {
      this.frames.push(run);
      if (this.frames.length > 24) this.frames.shift();
      // Late packets should not slow the clock; slowly track sustained changes.
      this.clockOffset += (offset - this.clockOffset) * (offset > this.clockOffset ? 0.18 : 0.035);
    }
    this.receivedAt = now;
    const corrected = previous && this.predicting ? this.project(now) : undefined;
    this.correction = previous && corrected ? {
      x: this.correction.x + previous.x - corrected.x,
      y: this.correction.y + previous.y - corrected.y,
    } : { x: 0, y: 0 };
  }

  private project(now: number) {
    const snapshot = this.snapshot!;
    const [first, second] = snapshot.players;
    const run: Run = { ...snapshot, players: second ? [{ ...first }, { ...second }] : [{ ...first }] };
    const elapsedTicks = Math.max(0, (now - this.receivedAt) * ticksPerMs);
    const firstInput = this.pending[0];
    const inputTicks = firstInput ? Math.floor(Math.max(0, now - firstInput.at) * ticksPerMs) + 1 : 0;
    const lead = Math.min(maxPredictionTicks, Math.max(Math.floor(elapsedTicks) + 2, inputTicks));
    let controls = this.confirmed;
    let index = 0;
    for (let tick = 0; tick < lead; tick++) {
      const event = this.pending[index];
      const time = now - (lead - 1 - tick) / ticksPerMs;
      if (event && event.at <= time) {
        controls = event.controls;
        index++;
      }
      // Re-anchor the remote player before each tick so local speculation cannot drag them along.
      if (second) Object.assign(run.players[1 - this.slot]!, snapshot.players[1 - this.slot]);
      predictPlayer(run, this.slot, controls);
    }
    return run.players[this.slot];
  }

  sample(now: number): Run | undefined {
    const latest = this.frames.at(-1);
    if (!latest) return;

    const elapsed = Math.max(0, Math.min(now - this.drawnAt, 100));
    const expectedTick = now * ticksPerMs + this.clockOffset - delayTicks;
    const nextTick = this.playbackTick + elapsed * ticksPerMs;
    const speed = Math.max(0.93, Math.min(1.07, 1 + (expectedTick - nextTick) * 0.035));
    this.playbackTick = Math.min(latest.tick, this.playbackTick + elapsed * ticksPerMs * speed);
    this.drawnAt = now;

    while (this.frames.length > 1 && this.frames[1].tick <= this.playbackTick) this.frames.shift();
    const [from, nextRun] = this.frames;
    const to = nextRun ?? from;
    const blend = nextRun ? Math.max(0, (this.playbackTick - from.tick) / (to.tick - from.tick)) : 0;
    const interpolate = (player: Run['players'][number], index: number) => {
      const next = to.players[index] ?? player;
      return { ...player, x: player.x + (next.x - player.x) * blend, y: player.y + (next.y - player.y) * blend,
        vx: player.vx + (next.vx - player.vx) * blend, vy: player.vy + (next.vy - player.vy) * blend };
    };
    const [first, second] = from.players;
    const players: Run['players'] = second ? [interpolate(first, 0), interpolate(second, 1)] : [interpolate(first, 0)];
    if (this.predicting) {
      const local = this.project(now);
      if (local) {
        const decay = Math.exp(-elapsed / 38);
        this.correction.x *= decay;
        this.correction.y *= decay;
        players[this.slot] = { ...local, x: local.x + this.correction.x, y: local.y + this.correction.y };
      }
    }
    return { ...from, tick: Math.floor(this.playbackTick), players };
  }
}
