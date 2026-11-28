import { STEP_RATE } from './expedition';
import type { Run } from './expedition';

const ticksPerMs = STEP_RATE / 1000;
const delayTicks = 100 * ticksPerMs;

export class RoomMotion {
  private frames: Run[] = [];
  private receivedAt = 0;
  private drawnAt = 0;
  private playbackTick = 0;
  private clockOffset = 0;

  clear() {
    this.frames = [];
  }

  push(run: Run, now: number) {
    const latest = this.frames.at(-1);
    const offset = run.tick - now * ticksPerMs;
    if (!latest || latest.seed !== run.seed || latest.resets !== run.resets ||
      latest.tick > run.tick || now - this.receivedAt > 1000) {
      this.frames = [run];
      this.playbackTick = run.tick - delayTicks;
      this.drawnAt = now;
      this.clockOffset = offset;
    } else if (latest.tick === run.tick) {
      this.frames[this.frames.length - 1] = run;
      return;
    } else {
      this.frames.push(run);
      if (this.frames.length > 24) this.frames.shift();
      // Late packets should not slow the clock; slowly track sustained changes.
      this.clockOffset += (offset - this.clockOffset) * (offset > this.clockOffset ? 0.18 : 0.035);
    }
    this.receivedAt = now;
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
    const [from, to] = this.frames;
    if (!to || this.playbackTick <= from.tick) return from;

    const blend = (this.playbackTick - from.tick) / (to.tick - from.tick);
    const interpolate = (player: Run['players'][number], index: number) => {
      const next = to.players[index] ?? player;
      return { ...player, x: player.x + (next.x - player.x) * blend, y: player.y + (next.y - player.y) * blend,
        vx: player.vx + (next.vx - player.vx) * blend, vy: player.vy + (next.vy - player.vy) * blend };
    };
    const [first, second] = from.players;
    const players: Run['players'] = second ? [interpolate(first, 0), interpolate(second, 1)] : [interpolate(first, 0)];
    return { ...from, tick: Math.floor(this.playbackTick), players };
  }
}
