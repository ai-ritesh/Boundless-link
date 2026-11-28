/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// A robust, deterministic, fast PRNG (Mulberry32)
export class SeededRandom {
  private state: number;

  constructor(seed: number) {
    this.state = seed || 1;
  }

  // Returns a value between [0, 1)
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Returns a value between [min, max)
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  // Returns an integer between [min, max] inclusive
  intRange(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }

  // Choose a random item from an array
  choice<T>(arr: T[]): T {
    const idx = Math.floor(this.next() * arr.length);
    return arr[idx];
  }
}

// Fully deterministic fast hash function for coordinates
export function hashCoords(x: number, y: number, seed: number): number {
  let h = seed ^ (x * 374761393) ^ (y * 668265263);
  h = Math.imul(h ^ (h >>> 15), h | 1);
  h ^= h + Math.imul(h ^ (h >>> 7), h | 61);
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
}

// Bilinear interpolation with smoothstep
function fade(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// 2D Value Noise
export function noise2D(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const x1 = x0 + 1;
  const y0 = Math.floor(y);
  const y1 = y0 + 1;

  const tx = fade(x - x0);
  const ty = fade(y - y0);

  const n00 = hashCoords(x0, y0, seed);
  const n10 = hashCoords(x1, y0, seed);
  const n01 = hashCoords(x0, y1, seed);
  const n11 = hashCoords(x1, y1, seed);

  const nx0 = lerp(n00, n10, tx);
  const nx1 = lerp(n01, n11, tx);

  return lerp(nx0, nx1, ty);
}

// Fractal Brownian Motion (fBm) - Multi-octave noise for rich landscapes
export function fbm2D(x: number, y: number, seed: number, octaves = 4, lacunarity = 2.0, gain = 0.5): number {
  let total = 0;
  let amplitude = 1.0;
  let frequency = 1.0;
  let maxValue = 0; // Used for normalizing the result

  for (let i = 0; i < octaves; i++) {
    total += noise2D(x * frequency, y * frequency, seed) * amplitude;
    maxValue += amplitude;
    amplitude *= gain;
    frequency *= lacunarity;
  }

  return total / maxValue;
}
