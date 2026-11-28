/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Chunk, Block, BlockType, BiomeType, ElementType } from '../types.js';
import { hashCoords, noise2D, fbm2D, SeededRandom } from './noise.js';

const CHUNK_SIZE = 16;
export const BLOCK_SIZE = 40; // Pixels per block

export function getBiomeForChunk(cx: number, cy: number, seed: number): BiomeType {
  // Vertical slicing for biome consistency
  if (cy <= -4) {
    // SKY ZONE
    const skyNoise = noise2D(cx * 0.1, cy * 0.1, seed + 100);
    return skyNoise < 0.45 ? 'floating_islands' : 'wind';
  } else if (cy >= 4) {
    // DEPTHS ZONE
    const depthNoise = noise2D(cx * 0.08, cy * 0.08, seed + 200);
    if (depthNoise < 0.25) return 'cave';
    if (depthNoise < 0.50) return 'ruins';
    if (depthNoise < 0.75) return 'crystal';
    return 'volcano';
  } else {
    // SURFACE ZONE
    const surfNoise = noise2D(cx * 0.07, 0, seed + 300);
    if (surfNoise < 0.35) return 'forest';
    if (surfNoise < 0.68) return 'desert';
    return 'ice';
  }
}

export function generateChunk(cx: number, cy: number, seed: number): Chunk {
  const biome = getBiomeForChunk(cx, cy, seed);
  const blocks: Block[][] = Array.from({ length: CHUNK_SIZE }, () =>
    Array.from({ length: CHUNK_SIZE }, () => ({ type: 'empty', element: 'none' }))
  );

  const rand = new SeededRandom(seed ^ (cx * 12345) ^ (cy * 6789));

  // Determine core shape of the landscape based on biome
  if (cy <= -4) {
    // --- SKY ZONE ---
    // Generate scattered floating platforms using thresholded noise
    for (let x = 0; x < CHUNK_SIZE; x++) {
      for (let y = 0; y < CHUNK_SIZE; y++) {
        const wx = cx * CHUNK_SIZE + x;
        const wy = cy * CHUNK_SIZE + y;
        const n = fbm2D(wx * 0.08, wy * 0.08, seed + 500, 3);
        
        // Threshold: only solid if noise is high, creating floating islands
        if (n > 0.58) {
          blocks[y][x] = {
            type: 'solid',
            element: biome === 'wind' ? 'wind' : 'none',
          };
        }
      }
    }
  } else if (cy >= 4) {
    // --- DEPTHS ZONE ---
    // Generate continuous subterranean caves using thresholded noise
    for (let x = 0; x < CHUNK_SIZE; x++) {
      for (let y = 0; y < CHUNK_SIZE; y++) {
        const wx = cx * CHUNK_SIZE + x;
        const wy = cy * CHUNK_SIZE + y;
        const caveNoise = fbm2D(wx * 0.06, wy * 0.06, seed + 600, 3);

        // Standard rock cavern
        if (caveNoise > 0.44) {
          blocks[y][x] = { type: 'solid', element: 'none' };
        }
      }
    }
  } else {
    // --- SURFACE ZONE (MINI MILITIA OUTPOST STYLE!) ---
    // Ground line at a certain y coordinate, plus floating islets and subterranean caverns
    for (let x = 0; x < CHUNK_SIZE; x++) {
      const wx = cx * CHUNK_SIZE + x;
      // Map global y coordinates of ground using noise:
      const groundHeightNoise = noise2D(wx * 0.05, 0, seed + 700) * 12 - 2; // oscillates around y = -2 to 10
      const groundY = Math.round(groundHeightNoise);

      for (let y = 0; y < CHUNK_SIZE; y++) {
        const wy = cy * CHUNK_SIZE + y;

        if (wy > groundY) {
          // Subterranean caverns: carve organic tunnels using thresholded 2D noise
          const tunnelNoise = fbm2D(wx * 0.07, wy * 0.07, seed + 1200, 3);
          if (tunnelNoise < 0.62) {
            blocks[y][x] = { type: 'solid', element: 'none' };
          } else {
            blocks[y][x] = { type: 'empty', element: 'none' };
          }
        } else if (wy === groundY) {
          blocks[y][x] = { type: 'solid', element: 'none' };
        } else {
          // Sky above ground: generate gorgeous floating rocky islets
          const isletNoise = fbm2D(wx * 0.1, wy * 0.1, seed + 1300, 3);
          if (isletNoise > 0.65) {
            blocks[y][x] = { type: 'solid', element: 'none' };
          }
        }
      }
    }
  }

  // --- BIO-SPECIFIC BLOCK MODIFIERS & INTERACTIVES ---
  // Apply visual styling, hazards, and special blocks
  for (let x = 0; x < CHUNK_SIZE; x++) {
    for (let y = 0; y < CHUNK_SIZE; y++) {
      const wx = cx * CHUNK_SIZE + x;
      const wy = cy * CHUNK_SIZE + y;
      const currentBlock = blocks[y][x];

      if (currentBlock.type === 'solid') {
        // Lava pools in Volcano biome
        if (biome === 'volcano' && y === CHUNK_SIZE - 1) {
          blocks[y][x] = { type: 'lava', element: 'fire' };
        }
        // Slippery Ice blocks in Ice biome
        else if (biome === 'ice' && y > 0 && blocks[y - 1][x].type === 'empty' && rand.next() < 0.4) {
          blocks[y][x] = { type: 'ice', element: 'ice' };
        }
      } else if (currentBlock.type === 'empty') {
        // Volcano biome can have dripping lava or small basalt structures
        if (biome === 'volcano' && y < CHUNK_SIZE - 1 && blocks[y + 1][x].type === 'solid' && rand.next() < 0.1) {
          blocks[y][x] = { type: 'lava', element: 'fire' };
        }
        // Water pools in Ice or Forest biomes
        else if ((biome === 'ice' || biome === 'forest') && y > 0 && y < CHUNK_SIZE - 1 && blocks[y + 1][x].type === 'solid' && rand.next() < 0.08) {
          blocks[y][x] = { type: 'water', element: 'water' };
        }
        // Organic vine climbing paths in forest
        else if (biome === 'forest' && y > 0 && y < CHUNK_SIZE - 2 && blocks[y - 1][x].type === 'solid' && rand.next() < 0.15) {
          // grow a small vertical vine hanging down
          for (let vy = y; vy < y + 4 && vy < CHUNK_SIZE; vy++) {
            if (blocks[vy][x].type === 'empty') {
              blocks[vy][x] = { type: 'vine', element: 'nature' };
            } else {
              break;
            }
          }
        }
        // Bouncy mushrooms in Forest/Nature regions
        else if (biome === 'forest' && y > 0 && y < CHUNK_SIZE - 1 && blocks[y + 1][x].type === 'solid' && rand.next() < 0.05) {
          blocks[y][x] = { type: 'bouncy', element: 'nature' };
        }
        // Ancient wind fans in wind and sky islands
        else if ((biome === 'wind' || biome === 'floating_islands') && y > 0 && y < CHUNK_SIZE - 1 && blocks[y + 1][x].type === 'solid' && rand.next() < 0.03) {
          blocks[y][x] = { type: 'fan', element: 'wind' };
        }
      }
    }
  }

  // --- PLACING PRIMARY STRUCTURES (CAMPFIRES, SHRINES, LORE, ANCHORS) ---
  // Find solid ground in the middle columns of the chunk to place interactive anchor points
  const midX = Math.floor(CHUNK_SIZE / 2);
  let groundY = -1;
  for (let y = CHUNK_SIZE - 2; y >= 0; y--) {
    if (blocks[y][midX].type === 'empty' && blocks[y + 1][midX].type === 'solid') {
      groundY = y;
      break;
    }
  }

  const chunkHash = hashCoords(cx, cy, seed + 800);

  if (groundY !== -1) {
    // 1. Shrines for elemental upgrades (rare)
    if (chunkHash < 0.04) {
      blocks[groundY][midX] = { type: 'shrine', element: 'none' };
      // Clear blocks around it so player can stand there
      if (groundY > 0) blocks[groundY - 1][midX] = { type: 'empty', element: 'none' };
      if (midX > 0) blocks[groundY][midX - 1] = { type: 'empty', element: 'none' };
      if (midX < CHUNK_SIZE - 1) blocks[groundY][midX + 1] = { type: 'empty', element: 'none' };
    }
    // 2. Campfires for resting/saving (moderate)
    else if (chunkHash < 0.15) {
      blocks[groundY][midX] = { type: 'campfire', element: 'none' };
      if (groundY > 0) blocks[groundY - 1][midX] = { type: 'empty', element: 'none' };
    }
    // 3. Lore glyphs (moderate)
    else if (chunkHash < 0.28) {
      blocks[groundY][midX] = { type: 'lore', element: 'none' };
      if (groundY > 0) blocks[groundY - 1][midX] = { type: 'empty', element: 'none' };
    }
  }

  // Ensure plenty of Grapple nodes are placed for swing physics, particularly in sky, caves and crystals
  const grappleChance = biome === 'floating_islands' || biome === 'crystal' ? 0.07 : 0.03;
  for (let x = 1; x < CHUNK_SIZE - 1; x++) {
    for (let y = 1; y < CHUNK_SIZE - 1; y++) {
      if (blocks[y][x].type === 'solid' && blocks[y + 1][x].type === 'empty' && rand.next() < grappleChance) {
        // Place a grapple anchor hanging under a ceiling block
        blocks[y + 1][x] = { type: 'grapple', element: 'none' };
      }
    }
  }

  // Conduit paths in ruins biome
  if (biome === 'ruins') {
    for (let x = 2; x < CHUNK_SIZE - 2; x += 3) {
      for (let y = 2; y < CHUNK_SIZE - 2; y += 3) {
        if (blocks[y][x].type === 'empty' && rand.next() < 0.3) {
          blocks[y][x] = { type: 'conduit', element: 'electricity' };
        }
      }
    }
  }

  return { cx, cy, blocks, biome };
}
