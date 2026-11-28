/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type BiomeType =
  | 'forest'
  | 'cave'
  | 'ice'
  | 'volcano'
  | 'wind'
  | 'ruins'
  | 'crystal'
  | 'desert'
  | 'floating_islands';

export type ElementType = 'none' | 'fire' | 'water' | 'wind' | 'ice' | 'electricity' | 'nature';

export interface Vector2D {
  x: number;
  y: number;
}

export interface PlayerState {
  id: string; // 'player1' or 'player2'
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  isGrounded: boolean;
  facingLeft: boolean;
  grapplingTo: Vector2D | null; // coordinate of grapple point, if any
  cosmeticId: string;
  isSaving: boolean; // whether player is trying to save at a resting spot
}

export interface RoomState {
  roomCode: string;
  seed: number;
  players: { [id: string]: PlayerState };
  unlockedAbilities: string[]; // e.g., ['grapple', 'fire', 'ice']
  activeElement: ElementType;
  lastSaveX: number;
  lastSaveY: number;
  hasSavedState: boolean;
  discoveredLore: string[]; // list of lore card IDs discovered
  worldInteractions: { [key: string]: boolean }; // dynamic session state (e.g. "door_12_34: true")
}

// Block/Tile representations for chunk rendering
export type BlockType =
  | 'empty'
  | 'solid'      // Standard block
  | 'semi_solid' // Can jump through from below
  | 'water'      // Swimmable/Dousable
  | 'lava'       // Hazard, cools with ice/water
  | 'ice'        // Slippery, melts with fire
  | 'vine'       // Climbable, burns with fire
  | 'grapple'    // Node that can be grappled
  | 'conduit'    // Electrical node
  | 'fan'        // Pushes player up/away
  | 'shrine'     // Unlock shrine
  | 'campfire'   // Safe resting/save point
  | 'gate'       // Ancient stone gate, opens when powered or triggered
  | 'switch'     // Pressure switch or crystal switch
  | 'lore'       // Glowing glyph containing lore
  | 'bouncy';    // Springy mushroom / spore

export interface Block {
  type: BlockType;
  element: ElementType;
  health?: number; // for meltable/burnable blocks
}

export interface Chunk {
  cx: number;
  cy: number;
  blocks: Block[][]; // 16x16 grid of blocks
  biome: BiomeType;
}

// Network Packets
export type NetworkMessage =
  | { type: 'welcome'; payload: { playerId: string; roomState: RoomState } }
  | { type: 'room-not-found'; payload: { roomCode: string } }
  | { type: 'room-full'; payload: { roomCode: string } }
  | { type: 'player-joined'; payload: { player: PlayerState; roomState: RoomState } }
  | { type: 'player-left'; payload: { playerId: string } }
  | { type: 'sync-state'; payload: RoomState }
  | { type: 'update-player'; payload: { id: string; x: number; y: number; vx: number; vy: number; isGrounded: boolean; facingLeft: boolean; grapplingTo: Vector2D | null; isSaving: boolean; cosmeticId: string } }
  | { type: 'trigger-save'; payload: { x: number; y: number } }
  | { type: 'save-confirmed'; payload: { roomState: RoomState } }
  | { type: 'unlock-ability'; payload: { ability: string; x: number; y: number } }
  | { type: 'set-element'; payload: { element: ElementType } }
  | { type: 'interact-world'; payload: { key: string; val: boolean } }
  | { type: 'discover-lore'; payload: { loreId: string } }
  | { type: 'ping' };

export const BIOMES: BiomeType[] = [
  'forest',
  'cave',
  'ice',
  'volcano',
  'wind',
  'ruins',
  'crystal',
  'desert',
  'floating_islands',
];

export const BIOME_COLORS: Record<BiomeType, { bg: string; accent: string; name: string }> = {
  forest: { bg: '#14301d', accent: '#4ade80', name: 'Whispering Canopy' },
  cave: { bg: '#1c1917', accent: '#a8a29e', name: 'Echoing Chasm' },
  ice: { bg: '#0c243c', accent: '#38bdf8', name: 'Glacial Spires' },
  volcano: { bg: '#290806', accent: '#ef4444', name: 'Infernal Core' },
  wind: { bg: '#132832', accent: '#60a5fa', name: 'Zephyr Crags' },
  ruins: { bg: '#22252a', accent: '#fbbf24', name: 'Ancient Tech-Ruins' },
  crystal: { bg: '#201633', accent: '#c084fc', name: 'Starlit Vault' },
  desert: { bg: '#33230b', accent: '#fbbf24', name: 'Scorching Dunes' },
  floating_islands: { bg: '#0b132b', accent: '#a5f3fc', name: 'Nebula Isles' },
};

export const COSMETICS = [
  { id: 'none', name: 'Spirit Aura', color: 'rgba(255, 255, 255, 0.8)' },
  { id: 'feather', name: 'Zephyr Plume', color: 'rgba(96, 165, 250, 0.9)' },
  { id: 'crown', name: 'Royal Corona', color: 'rgba(251, 191, 36, 0.9)' },
  { id: 'horns', name: 'Magma Horns', color: 'rgba(239, 68, 68, 0.9)' },
  { id: 'leaf', name: 'Sprout Foliage', color: 'rgba(74, 222, 128, 0.9)' },
  { id: 'halo', name: 'Ethereal Halo', color: 'rgba(232, 121, 249, 0.9)' },
];

export const LORE_ITEMS: Record<string, { title: string; text: string }> = {
  intro: {
    title: 'The Great Link',
    text: 'Ancient texts tell of the Bound Souls, two avatars joined by an unbreakable tether of light. When the elements went into chaos, they walked together, anchoring one another against the abyss.'
  },
  fire: {
    title: 'The Core Hearth',
    text: 'The Fire Infusion was forged deep in the volcanic basements. It is said that when the chain is ignited, the glowing strand melts the frozen barriers of the absolute zero biomes.'
  },
  water: {
    title: 'The Ocean Tear',
    text: 'Water flows through the roots of the forest, bringing life. An infused chain channels the dynamic waves to quench basalt flows and summon bridges from botanical spores.'
  },
  wind: {
    title: 'The Zephyr Flight',
    text: 'Caught between sky and stone, the Wind Infusion transforms the energy of the chain into a solar sail. Stretched taut in the howling drafts, it lets you drift safely through floating islands.'
  },
  electricity: {
    title: 'The Conductive Circuit',
    text: 'The Ancients built stone machines powered by static discharge. Stretching the electric chain across dual copper nodes forms a continuous circuit, restoring life to deep underground ruins.'
  },
  ice: {
    title: 'The Unyielding Frost',
    text: 'Glacial spires hold secrets of pre-collapse archives. Freezing the link solidifies rushing cascades, creating safe pathways across toxic currents and locking fast-moving mechanisms.'
  },
  nature: {
    title: 'The Eternal Sprout',
    text: 'Nature responds to the frequency of the tether. When saturated with organic energy, the chain acts as a living trellis, instantly spawning handholds along bare rock surfaces.'
  },
  ruins: {
    title: 'The Broken Guardians',
    text: 'These massive ruins are not tombs, but conduits. The builders did not use walls or gates to keep things out, but rather to direct the natural elemental flows of the planet.'
  },
  crystal: {
    title: 'The Harmonic Shards',
    text: 'Crystals vibrate when tension is applied. When the magical tether is stretched to its limit, the resonance can shake loose secret pathways otherwise invisible to the naked eye.'
  }
};

export interface Quest {
  id: string;
  title: string;
  description: string;
  target: number;
  progress: number;
  completed: boolean;
  rewardText: string;
  rewardType: 'speed' | 'trail' | 'crown' | 'wings' | 'halo';
}

