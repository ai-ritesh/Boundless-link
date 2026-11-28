/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useEffect, useState, useMemo } from 'react';
import { Eye } from 'lucide-react';
import { networkManager } from '../utils/network.js';
import { generateChunk, BLOCK_SIZE, getBiomeForChunk } from '../utils/worldGenerator.js';
import { Chunk, Block, BlockType, BiomeType, ElementType, Vector2D, PlayerState, LORE_ITEMS, Quest } from '../types.js';

// Particle Structure for visual polish
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
  type: 'sparkle' | 'ash' | 'bubble' | 'leaf' | 'snow' | 'spark';
}

interface GameCanvasProps {
  onLoreDiscovered: (title: string, text: string) => void;
  onShowNotification: (text: string, type: 'success' | 'info' | 'warning') => void;
  isSandboxMode: boolean; // if true, client controls both players
  isSinglePlayerMode?: boolean;
  activePlayerId?: 'player1' | 'player2';
  companionStance?: 'follow' | 'anchor';
  onSetActivePlayerId?: (id: 'player1' | 'player2') => void;
  onSetCompanionStance?: (stance: 'follow' | 'anchor') => void;
  quests?: Quest[];
  onUpdateQuestProgress?: (id: string, val: number) => void;
}

// Rope Simulation Node
interface RopeNode {
  x: number;
  y: number;
  oldX: number;
  oldY: number;
}

export default function GameCanvas({
  onLoreDiscovered,
  onShowNotification,
  isSandboxMode,
  isSinglePlayerMode = false,
  activePlayerId = 'player1',
  companionStance = 'follow',
  onSetActivePlayerId,
  onSetCompanionStance,
  quests = [],
  onUpdateQuestProgress,
}: GameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const isSinglePlayerModeRef = useRef<boolean>(isSinglePlayerMode);
  const activePlayerIdRef = useRef<'player1' | 'player2'>(activePlayerId);
  const companionStanceRef = useRef<'follow' | 'anchor'>(companionStance);

  // Sync refs with props
  useEffect(() => {
    isSinglePlayerModeRef.current = isSinglePlayerMode;
  }, [isSinglePlayerMode]);

  useEffect(() => {
    // Prevent the newly controlled player from getting stuck in walls when swapping characters!
    // We swap the player positions so they switch seamlessly under the cursor/main focus.
    if (isSinglePlayerModeRef.current) {
      const oldActive = activePlayerIdRef.current;
      const newActive = activePlayerId;
      if (oldActive !== newActive) {
        const pOld = oldActive === 'player1' ? p1Ref.current : p2Ref.current;
        const pNew = newActive === 'player1' ? p1Ref.current : p2Ref.current;

        // Swap coordinates so the new player starts exactly where the old player was safely standing
        const tempX = pOld.x;
        const tempY = pOld.y;
        const tempVx = pOld.vx;
        const tempVy = pOld.vy;

        pOld.x = pNew.x;
        pOld.y = pNew.y;
        pOld.vx = pNew.vx;
        pOld.vy = pNew.vy;

        pNew.x = tempX;
        pNew.y = tempY;
        pNew.vx = tempVx;
        pNew.vy = tempVy;
        pNew.isGrounded = pOld.isGrounded;

        // Reset rope node endpoints
        const nodes = chainNodesRef.current;
        if (nodes.length > 0) {
          nodes[0].x = p1Ref.current.x;
          nodes[0].y = p1Ref.current.y - 9;
          nodes[nodes.length - 1].x = p2Ref.current.x;
          nodes[nodes.length - 1].y = p2Ref.current.y - 9;
        }
      }
    }
    activePlayerIdRef.current = activePlayerId;
  }, [activePlayerId]);

  useEffect(() => {
    companionStanceRef.current = companionStance;
  }, [companionStance]);

  // Local game states that don't need constant React renders for 60fps loop
  const gameLoopRef = useRef<number | null>(null);

  // Player state stores
  const p1Ref = useRef<PlayerState>({
    id: 'player1',
    name: 'Sol',
    x: 200,
    y: -100,
    vx: 0,
    vy: 0,
    isGrounded: false,
    facingLeft: false,
    grapplingTo: null,
    cosmeticId: 'none',
    isSaving: false,
  });

  const p2Ref = useRef<PlayerState>({
    id: 'player2',
    name: 'Luna',
    x: 280,
    y: -100,
    vx: 0,
    vy: 0,
    isGrounded: false,
    facingLeft: true,
    grapplingTo: null,
    cosmeticId: 'none',
    isSaving: false,
  });

  // Jetpack Fuel reservoirs (0 to 100)
  const jetpackP1Ref = useRef<number>(100);
  const jetpackP2Ref = useRef<number>(100);

  // Track cached procedural chunks
  const chunkCacheRef = useRef<Map<string, Chunk>>(new Map());

  // Input Tracking
  const inputsRef = useRef({
    // Player 1 controls
    p1: { left: false, right: false, up: false, down: false, jump: false, grapple: false, dash: false, run: false },
    // Player 2 controls (arrows in sandbox mode, else ignored)
    p2: { left: false, right: false, up: false, down: false, jump: false, grapple: false, dash: false, run: false },
  });

  // Virtual touch controls for Android simulation
  const touchJoystickRef = useRef<Vector2D>({ x: 0, y: 0 });
  const touchButtonsRef = useRef({ left: false, right: false, up: false, down: false, jump: false, grapple: false, run: false });

  // Camera viewport
  const cameraRef = useRef<Vector2D>({ x: 200, y: -100 });

  // Particle System
  const particlesRef = useRef<Particle[]>([]);

  // Physics Chain Verlet properties
  const chainNodesRef = useRef<RopeNode[]>([]);
  const maxChainLength = 240; // max distance between players
  const chainPointsCount = 12;

  // Track currently hovered interactive block
  const [activePrompt, setActivePrompt] = useState<string | null>(null);
  const activePromptActionRef = useRef<(() => void) | null>(null);

  // Zoom control state and ref (default is 0.48 for spacious retro Pokemon-style viewport)
  const [zoom, setZoom] = useState<number>(0.48);
  const zoomRef = useRef<number>(0.48);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  // Quests & Crystal Collector references
  const questsRef = useRef<Quest[]>(quests);
  const onUpdateQuestProgressRef = useRef<((id: string, val: number) => void) | undefined>(onUpdateQuestProgress);
  const collectedCrystalsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    questsRef.current = quests;
  }, [quests]);

  // Prevent browser zoom and double-tap zoom on mobile
  useEffect(() => {
    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        e.preventDefault();
      }
    };
    
    let lastTouchTime = 0;
    const handleDoubleTap = (e: TouchEvent) => {
      const now = Date.now();
      if (now - lastTouchTime < 300) {
        e.preventDefault();
      }
      lastTouchTime = now;
    };

    const handleGestureStart = (e: Event) => {
      e.preventDefault();
    };

    const wrapper = containerRef.current;
    if (wrapper) {
      wrapper.addEventListener('touchstart', handleTouchStart, { passive: false });
      wrapper.addEventListener('touchstart', handleDoubleTap, { passive: false });
      wrapper.addEventListener('gesturestart', handleGestureStart, { passive: false });
    }

    return () => {
      if (wrapper) {
        wrapper.removeEventListener('touchstart', handleTouchStart);
        wrapper.removeEventListener('touchstart', handleDoubleTap);
        wrapper.removeEventListener('gesturestart', handleGestureStart);
      }
    };
  }, []);

  // --- ADVENTURE GAMEPLAY EXTENSIONS ---
  const worldEventRef = useRef({ type: 'none', timer: 0, status: 'idle', duration: 1200, intensity: 0 });
  const debrisRef = useRef<any[]>([]);
  const monstersRef = useRef<any[]>([]);
  const bossRef = useRef({ type: 'none', hp: 0, maxHp: 100, x: 0, y: 0, vx: 0, vy: 0, attackTimer: 0, stateTimer: 0, phase: 1 });
  const spawnedChunksRef = useRef<Set<string>>(new Set());
  
  // Firing and Traps references
  const playerProjectilesRef = useRef<any[]>([]);
  const trapsRef = useRef<any[]>([]);
  const paralysisStateRef = useRef({
    player1: { type: null as 'grass' | 'rock' | 'frost' | null, timer: 0, hp: 20 },
    player2: { type: null as 'grass' | 'rock' | 'frost' | null, timer: 0, hp: 20 },
  });
  const lastFireTimeRef = useRef({ p1: 0, p2: 0 });
  
  // Abilities tracking
  const dashCooldownP1Ref = useRef(0);
  const dashCooldownP2Ref = useRef(0);
  const doubleJumpP1Ref = useRef(0);
  const doubleJumpP2Ref = useRef(0);
  const prevJumpP1Ref = useRef(false);
  const prevJumpP2Ref = useRef(false);
  
  // Screen shaking
  const shakeXRef = useRef(0);
  const shakeYRef = useRef(0);
  
  // Storm/weather flashing
  const flashTimerRef = useRef(0);

  useEffect(() => {
    onUpdateQuestProgressRef.current = onUpdateQuestProgress;
  }, [onUpdateQuestProgress]);

  // Trigger once to bootstrap the chain simulation nodes
  useEffect(() => {
    const nodes: RopeNode[] = [];
    const p1 = p1Ref.current;
    const p2 = p2Ref.current;
    for (let i = 0; i < chainPointsCount; i++) {
      const ratio = i / (chainPointsCount - 1);
      const ix = p1.x + (p2.x - p1.x) * ratio;
      const iy = p1.y + (p2.y - p1.y) * ratio;
      nodes.push({ x: ix, y: iy, oldX: ix, oldY: iy });
    }
    chainNodesRef.current = nodes;
  }, []);

  // Sync player position variables on welcome / sync state
  useEffect(() => {
    const handleNetworkMessage = (e: any) => {
      const data = e.detail;
      const myId = networkManager.playerId;

      if (data.type === 'welcome') {
        const room = data.payload.roomState;
        if (room.players.player1) p1Ref.current = { ...room.players.player1 };
        if (room.players.player2) p2Ref.current = { ...room.players.player2 };
        const initialActiveId = isSinglePlayerModeRef.current ? activePlayerIdRef.current : (myId || 'player1');
        const initialActivePlayer = initialActiveId === 'player1' ? p1Ref.current : p2Ref.current;
        cameraRef.current = {
          x: initialActivePlayer.x,
          y: initialActivePlayer.y - 9,
        };
        // Rebuild chain nodes
        const nodes: RopeNode[] = [];
        for (let i = 0; i < chainPointsCount; i++) {
          const ratio = i / (chainPointsCount - 1);
          const ix = p1Ref.current.x + (p2Ref.current.x - p1Ref.current.x) * ratio;
          const iy = p1Ref.current.y + (p2Ref.current.y - p1Ref.current.y) * ratio;
          nodes.push({ x: ix, y: iy, oldX: ix, oldY: iy });
        }
        chainNodesRef.current = nodes;
      } else if (data.type === 'update-player') {
        const payload = data.payload;
        // Only update non-local player to prevent desync judder
        if (payload.id === 'player1' && myId !== 'player1' && !isSandboxMode) {
          const p = p1Ref.current;
          const dx = payload.x - p.x;
          const dy = payload.y - p.y;
          if (Math.abs(dx) > 120 || Math.abs(dy) > 120) {
            p.x = payload.x;
            p.y = payload.y;
          } else {
            p.x += dx * 0.45;
            p.y += dy * 0.45;
          }
          p.vx = payload.vx;
          p.vy = payload.vy;
          p.isGrounded = payload.isGrounded;
          p.facingLeft = payload.facingLeft;
          p.grapplingTo = payload.grapplingTo;
          p.isSaving = payload.isSaving;
          if (payload.cosmeticId) p.cosmeticId = payload.cosmeticId;
        } else if (payload.id === 'player2' && myId !== 'player2' && !isSandboxMode) {
          const p = p2Ref.current;
          const dx = payload.x - p.x;
          const dy = payload.y - p.y;
          if (Math.abs(dx) > 120 || Math.abs(dy) > 120) {
            p.x = payload.x;
            p.y = payload.y;
          } else {
            p.x += dx * 0.45;
            p.y += dy * 0.45;
          }
          p.vx = payload.vx;
          p.vy = payload.vy;
          p.isGrounded = payload.isGrounded;
          p.facingLeft = payload.facingLeft;
          p.grapplingTo = payload.grapplingTo;
          p.isSaving = payload.isSaving;
          if (payload.cosmeticId) p.cosmeticId = payload.cosmeticId;
        }
      } else if (data.type === 'save-confirmed') {
        onShowNotification('Safe Rest Logged! Progress Synced Successfully.', 'success');
        p1Ref.current.isSaving = false;
        p2Ref.current.isSaving = false;
      }
    };

    window.addEventListener('game-network-packet', handleNetworkMessage);
    return () => {
      window.removeEventListener('game-network-packet', handleNetworkMessage);
    };
  }, [isSandboxMode]);

  // --- LOCAL TRIGGER FOR DYNAMIC EVENTS AND BOSSES ---
  const triggerEventLocally = (type: string) => {
    worldEventRef.current = {
      type,
      timer: 0,
      status: 'active',
      duration: 1200, // 20 seconds at 60fps
      intensity: 1.0,
    };
    onShowNotification(`🚨 WARNING: '${type.toUpperCase()}' DISASTER EVENT INITIATED!`, 'warning');
    
    // Spawn 15 spectacular warning particles around camera
    for (let k = 0; k < 15; k++) {
      spawnParticle(
        cameraRef.current.x + (Math.random() * 400 - 200),
        cameraRef.current.y + (Math.random() * 400 - 200),
        Math.random() * 4 - 2,
        Math.random() * 4 - 2,
        '#ef4444',
        5,
        40,
        'sparkle'
      );
    }

    // Trigger Boss summon at event peak if not already active!
    const bossTypeMap: Record<string, string> = {
      earthquake: 'titan',
      storm: 'dragon',
      eclipse: 'colossus',
      eruption: 'leviathan',
      collapse: 'worm',
    };
    const bType = bossTypeMap[type];
    if (bType) {
      bossRef.current = {
        type: bType,
        hp: 100,
        maxHp: 100,
        x: cameraRef.current.x,
        y: cameraRef.current.y - 120,
        vx: 0,
        vy: 0,
        attackTimer: 0,
        stateTimer: 0,
        phase: 1,
      };
      onShowNotification(`👿 EPIC BOSS DESCENDED: SUMMONED ${bType.toUpperCase()}!`, 'warning');
    } else {
      bossRef.current.type = 'none';
    }
  };

  const fireProjectile = (playerId: 'player1' | 'player2', targetX?: number, targetY?: number) => {
    const p = playerId === 'player1' ? p1Ref.current : p2Ref.current;
    
    // Check if player is paralyzed
    const paralysis = paralysisStateRef.current[playerId];
    if (paralysis.type) return;

    // Rate limit firing to every 220ms
    const now = Date.now();
    if (now - lastFireTimeRef.current[playerId] < 220) return;
    lastFireTimeRef.current[playerId] = now;

    // Auto-aiming logic!
    let aimX = targetX;
    let aimY = targetY;

    if (aimX === undefined || aimY === undefined) {
      // Find closest monster
      const monsters = monstersRef.current;
      let closestMonster = null;
      let minMDist = Infinity;
      monsters.forEach((m) => {
        const d = Math.sqrt((m.x - p.x) ** 2 + (m.y - p.y) ** 2);
        if (d < minMDist) {
          minMDist = d;
          closestMonster = m;
        }
      });

      // Also check boss
      const boss = bossRef.current;
      if (boss && boss.type !== 'none') {
        const d = Math.sqrt((boss.x - p.x) ** 2 + (boss.y - p.y) ** 2);
        if (d < minMDist) {
          minMDist = d;
          closestMonster = boss;
        }
      }

      // If a target was found within a reasonable range (500px), aim at them!
      if (closestMonster && minMDist < 500) {
        aimX = (closestMonster as any).x;
        aimY = (closestMonster as any).y;
      }
    }

    // Calculate velocity
    let vx = 0;
    let vy = 0;
    if (aimX !== undefined && aimY !== undefined) {
      const dx = aimX - p.x;
      const dy = aimY - (p.y - 9);
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 0) {
        vx = (dx / dist) * 7.5;
        vy = (dy / dist) * 7.5;
      }
    } else {
      vx = p.facingLeft ? -7.5 : 7.5;
      vy = 0;
    }

    const element = networkManager.roomState?.activeElement || 'none';
    const elementColorMap: Record<string, string> = {
      fire: '#ef4444',
      water: '#3b82f6',
      wind: '#60a5fa',
      ice: '#22d3ee',
      electricity: '#f59e0b',
      nature: '#22c55e',
      none: '#f1f5f9'
    };
    const projColor = elementColorMap[element] || '#f1f5f9';
    
    // Play cool projectile shoot particle puff!
    for (let k = 0; k < 6; k++) {
      spawnParticle(
        p.x, p.y - 9, 
        vx * 0.4 + (Math.random() * 2 - 1), 
        vy * 0.4 + (Math.random() * 2 - 1), 
        projColor, 3.5, 15, 'sparkle'
      );
    }

    playerProjectilesRef.current.push({
      id: Math.random().toString(),
      x: p.x,
      y: p.y - 9,
      vx,
      vy,
      element,
      color: projColor,
      radius: 5,
      owner: playerId,
      life: 0,
      maxLife: 75, // frames
    });
  };

  // Handle key listeners
  useEffect(() => {
    const handleTriggerEvent = (e: any) => {
      const evType = e.detail?.eventType;
      if (evType) {
        triggerEventLocally(evType);
      }
    };
    window.addEventListener('trigger-world-event', handleTriggerEvent);

    const handleKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();

      // Single player swap and stance controls
      if (isSinglePlayerModeRef.current) {
        if (k === 'q' || k === 'tab') {
          e.preventDefault();
          const nextPlayer = activePlayerIdRef.current === 'player1' ? 'player2' : 'player1';
          if (onSetActivePlayerId) onSetActivePlayerId(nextPlayer);
          onShowNotification(`Soul control swapped to ${nextPlayer === 'player1' ? 'Sol' : 'Luna'}!`, 'success');
          return;
        }
        if (k === 'c') {
          const nextStance = companionStanceRef.current === 'follow' ? 'anchor' : 'follow';
          if (onSetCompanionStance) onSetCompanionStance(nextStance);
          onShowNotification(`Companion AI set to ${nextStance === 'follow' ? 'Follow Mode' : 'Anchored Meditation'}`, 'info');
          return;
        }
      }

      // Player 1 WASD + SPACE / E (Grapple) + V (Dash)
      if (k === 'a') inputsRef.current.p1.left = true;
      if (k === 'd') inputsRef.current.p1.right = true;
      if (k === 'w') inputsRef.current.p1.up = true;
      if (k === 's') inputsRef.current.p1.down = true;
      if (k === ' ' || k === 'k') inputsRef.current.p1.jump = true;
      if (k === 'e' || k === 'l') inputsRef.current.p1.grapple = true;
      if (k === 'v' || k === 'g') inputsRef.current.p1.dash = true;
      if (k === 'shift' || k === 'r') inputsRef.current.p1.run = true;

      // Player 2 Arrows + Numpad / alternate + B (Dash)
      if (k === 'arrowleft') inputsRef.current.p2.left = true;
      if (k === 'arrowright') inputsRef.current.p2.right = true;
      if (k === 'arrowup') inputsRef.current.p2.up = true;
      if (k === 'arrowdown') inputsRef.current.p2.down = true;
      if (k === 'enter' || k === 'z') inputsRef.current.p2.jump = true;
      if (k === 'shift' || k === 'x') inputsRef.current.p2.grapple = true;
      if (k === 'b') inputsRef.current.p2.dash = true;
      if (k === 'c') inputsRef.current.p2.run = true;

      // Trigger interactive prompts with F or ArrowUp / W
      if (k === 'f' || k === 'w' || k === 'arrowup') {
        if (activePromptActionRef.current) {
          activePromptActionRef.current();
          return;
        }
      }

      // F and P to fire elemental projectiles
      if (k === 'f') {
        fireProjectile('player1');
      }
      if (k === 'p') {
        fireProjectile('player2');
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'a') inputsRef.current.p1.left = false;
      if (k === 'd') inputsRef.current.p1.right = false;
      if (k === 'w') inputsRef.current.p1.up = false;
      if (k === 's') inputsRef.current.p1.down = false;
      if (k === ' ' || k === 'k') inputsRef.current.p1.jump = false;
      if (k === 'e' || k === 'l') inputsRef.current.p1.grapple = false;
      if (k === 'v' || k === 'g') inputsRef.current.p1.dash = false;
      if (k === 'shift' || k === 'r') inputsRef.current.p1.run = false;

      if (k === 'arrowleft') inputsRef.current.p2.left = false;
      if (k === 'arrowright') inputsRef.current.p2.right = false;
      if (k === 'arrowup') inputsRef.current.p2.up = false;
      if (k === 'arrowdown') inputsRef.current.p2.down = false;
      if (k === 'enter' || k === 'z') inputsRef.current.p2.jump = false;
      if (k === 'shift' || k === 'x') inputsRef.current.p2.grapple = false;
      if (k === 'b') inputsRef.current.p2.dash = false;
      if (k === 'c') inputsRef.current.p2.run = false;
    };

    // Click/Touch canvas directly to aim fire
    const handleCanvasClick = (e: MouseEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const clickX = (e.clientX - rect.left) / (rect.width / canvas.width) * canvas.width;
      const clickY = (e.clientY - rect.top) / (rect.height / canvas.height) * canvas.height;
      
      const width = canvas.width / window.devicePixelRatio;
      const height = canvas.height / window.devicePixelRatio;
      
      const worldClickX = (clickX / window.devicePixelRatio - width / 2) / zoomRef.current + cameraRef.current.x;
      const worldClickY = (clickY / window.devicePixelRatio - height / 2) / zoomRef.current + cameraRef.current.y;
      
      fireProjectile('player1', worldClickX, worldClickY);
    };

    const canvas = canvasRef.current;
    if (canvas) {
      canvas.addEventListener('mousedown', handleCanvasClick);
    }

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      if (canvas) {
        canvas.removeEventListener('mousedown', handleCanvasClick);
      }
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('trigger-world-event', handleTriggerEvent);
    };
  }, []);

  // Helper: Chunk Fetch & Cache
  const getChunkCached = (cx: number, cy: number, seed: number): Chunk => {
    const key = `${cx},${cy}`;
    let chunk = chunkCacheRef.current.get(key);
    if (!chunk) {
      chunk = generateChunk(cx, cy, seed);
      chunkCacheRef.current.set(key, chunk);
    }
    return chunk;
  };

  // Helper: Block Check
  const getBlockAtWorldCoords = (wx: number, wy: number, seed: number): { block: Block; cx: number; cy: number; bx: number; by: number } => {
    const blockX = Math.floor(wx / BLOCK_SIZE);
    const blockY = Math.floor(wy / BLOCK_SIZE);
    const cx = Math.floor(blockX / 16);
    const cy = Math.floor(blockY / 16);
    const bx = ((blockX % 16) + 16) % 16;
    const by = ((blockY % 16) + 16) % 16;

    const chunk = getChunkCached(cx, cy, seed);
    return { block: chunk.blocks[by][bx], cx, cy, bx, by };
  };

  // Helper: Set Block At World Coordinates (for melting/switches/destruction)
  const setBlockAtWorldCoords = (wx: number, wy: number, type: BlockType, element: ElementType, seed: number) => {
    const { cx, cy, bx, by } = getBlockAtWorldCoords(wx, wy, seed);
    const chunk = getChunkCached(cx, cy, seed);
    chunk.blocks[by][bx] = { type, element };
  };

  // Canvas Drawing & Physics Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let localFrameId: number;

    // Set high-res scaling with ResizeObserver for ultra-responsive sizing
    const resizeCanvas = (entryWidth?: number, entryHeight?: number) => {
      const pWidth = entryWidth || canvas.parentElement?.clientWidth || 800;
      const pHeight = entryHeight || canvas.parentElement?.clientHeight || 500;
      canvas.width = pWidth * window.devicePixelRatio;
      canvas.height = pHeight * window.devicePixelRatio;
      canvas.style.width = `${pWidth}px`;
      canvas.style.height = `${pHeight}px`;
      ctx.imageSmoothingEnabled = false;
    };
    resizeCanvas();

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        resizeCanvas(width, height);
      }
    });

    if (canvas.parentElement) {
      resizeObserver.observe(canvas.parentElement);
    }

    window.addEventListener('resize', () => resizeCanvas());

    // Main Game Loop Execution
    const loop = () => {
      const roomSeed = networkManager.roomState?.seed || 12345;
      const activeElement = networkManager.roomState?.activeElement || 'none';
      const myId = networkManager.playerId || 'player1';

      // Width and height in logic pixels
      const width = canvas.width / window.devicePixelRatio;
      const height = canvas.height / window.devicePixelRatio;

      // Determine which player is local (the one with inputs)
      // Sol = Player 1, Luna = Player 2
      const isSolLocal = isSandboxMode || myId === 'player1';
      const isLunaLocal = isSandboxMode || myId === 'player2';

      // 1. UPDATE PLAYERS (LOCAL PHYSICS & INPUTS)
      const updatePlayerPhysics = (p: PlayerState, inputs: typeof inputsRef.current.p1) => {
        // Check if paralyzed by cooperative hidden trap
        const isP1 = p.id === 'player1';
        const paralysis = isP1 ? paralysisStateRef.current.player1 : paralysisStateRef.current.player2;
        if (paralysis.type) {
          p.vx = 0;
          p.vy = 0;
          p.grapplingTo = null;
          return;
        }

        // Apply elements factors (water, ice, etc.)
        const currentBlockInfo = getBlockAtWorldCoords(p.x, p.y - 8, roomSeed);
        const insideWater = currentBlockInfo.block.type === 'water';
        const onIce = currentBlockInfo.block.type === 'ice';
        const onBouncy = currentBlockInfo.block.type === 'bouncy';

        // High viscosity drag inside water
        const isRunning = inputs.run;
        const runMultiplier = isRunning ? 1.75 : 1.0;
        const speedQuestCompleted = questsRef.current?.find((q) => q.id === 'glyph')?.completed;
        const maxSpeedMultiplier = (speedQuestCompleted ? 1.2 : 1.0) * runMultiplier;
        const dragX = insideWater ? 0.75 : onIce ? 0.985 : 0.96;
        const gravity = insideWater ? 0.12 : 0.45;
        const runForce = (insideWater ? 0.35 : onIce ? 0.25 : 0.65) * maxSpeedMultiplier;
        const maxSpeedX = (insideWater ? 2.5 : 4.5) * maxSpeedMultiplier;
        const jumpForce = insideWater ? -3.0 : -9.5;

        // Apply Horizontal movement
        if (inputs.left) {
          p.vx -= runForce;
          p.facingLeft = true;
        } else if (inputs.right) {
          p.vx += runForce;
          p.facingLeft = false;
        } else {
          // Slow down very smoothly and slowly when controls are released
          p.vx *= 0.975;
        }

        // Speed clamping
        if (p.vx > maxSpeedX) p.vx = maxSpeedX;
        if (p.vx < -maxSpeedX) p.vx = -maxSpeedX;

        // Apply gravity
        let activeGravity = gravity;
        if (!p.isGrounded && p.vy > 0 && !insideWater) {
          // If no controls are held, fall extremely slowly and float down elegantly
          const anyActiveMovement = inputs.left || inputs.right || inputs.up || inputs.down || inputs.jump;
          const floatFactor = anyActiveMovement ? 0.5 : 0.15;
          const dampFactor = anyActiveMovement ? 0.94 : 0.82;
          activeGravity = gravity * floatFactor;
          p.vy *= dampFactor;
        }
        p.vy += activeGravity;

        // Fan push vectors
        const belowBlockInfo = getBlockAtWorldCoords(p.x, p.y + 8, roomSeed);
        if (belowBlockInfo.block.type === 'fan' || currentBlockInfo.block.type === 'fan') {
          p.vy -= 0.85; // strong draft upward
          // Spawn upward leaves/sparkles
          if (Math.random() < 0.2) {
            spawnParticle(p.x + (Math.random() * 16 - 8), p.y + 20, 0, -3, '#60a5fa', 4, 30, 'sparkle');
          }
        }

        // Climbable Vines Mechanics
        const isClimbingVine = currentBlockInfo.block.type === 'vine';
        if (isClimbingVine) {
          p.vy *= 0.5; // low fall rate on vine
          if (inputs.up) {
            p.vy = -2.5;
          } else if (inputs.down) {
            p.vy = 2.5;
          } else {
            p.vy = 0; // hang still
          }
        }

        // Bounce-pad triggers
        if (onBouncy || belowBlockInfo.block.type === 'bouncy') {
          p.vy = -14.0;
          p.isGrounded = false;
          // Spawn springy green spores
          for (let k = 0; k < 6; k++) {
            spawnParticle(p.x, p.y + 12, (Math.random() * 4 - 2), -5, '#4ade80', 6, 25, 'leaf');
          }
        }

        // Jump & Jetpack Flight mechanics (fly as much as you can!)
        const prevJump = isP1 ? prevJumpP1Ref.current : prevJumpP2Ref.current;
        const jumpCount = isP1 ? doubleJumpP1Ref.current : doubleJumpP2Ref.current;
        const unlockedAbilities = networkManager.roomState?.unlockedAbilities || [];

        if (p.isGrounded || insideWater) {
          if (isP1) doubleJumpP1Ref.current = 0;
          else doubleJumpP2Ref.current = 0;
        }

        if (inputs.jump) {
          if (p.isGrounded) {
            p.vy = jumpForce;
            p.isGrounded = false;
            // Spawn little ground jump dust
            for (let k = 0; k < 4; k++) {
              spawnParticle(p.x, p.y + 18, (Math.random() * 2 - 1), -0.5, '#52525b', 4, 15, 'ash');
            }
          } else if (insideWater) {
            p.vy = jumpForce * 0.8; // swim upward
          } else {
            // Mid-air: check double jump first
            if (!prevJump && unlockedAbilities.includes('double_jump') && jumpCount < 1) {
              p.vy = jumpForce * 0.85; // nice lift!
              if (isP1) doubleJumpP1Ref.current = 1;
              else doubleJumpP2Ref.current = 1;
              onShowNotification(`✨ DOUBLE JUMP AWAKENED!`, 'info');
              // Spawn sparks!
              for (let k = 0; k < 10; k++) {
                spawnParticle(p.x, p.y, Math.random() * 4 - 2, Math.random() * -3, isP1 ? '#fbbf24' : '#22d3ee', 5, 20, 'sparkle');
              }
            }
          }
        }

        // Glide Ability: slow falling if jump is held
        if (unlockedAbilities.includes('glide') && inputs.jump && p.vy > 0.5) {
          p.vy = Math.min(p.vy, 1.2); // Glide down slowly!
          if (Math.random() < 0.2) {
            spawnParticle(p.x, p.y + 10, Math.random() * 2 - 1, 1, '#ffffff', 3, 15, 'snow');
          }
        }

        // Wall Climb & Wall Jump Ability
        if (unlockedAbilities.includes('wall_climb') && !p.isGrounded) {
          const pushLeft = inputs.left;
          const pushRight = inputs.right;
          const isWallLeft = getBlockAtWorldCoords(p.x - 10, p.y - 8, roomSeed).block.type === 'solid';
          const isWallRight = getBlockAtWorldCoords(p.x + 10, p.y - 8, roomSeed).block.type === 'solid';
          
          if ((pushLeft && isWallLeft) || (pushRight && isWallRight)) {
            p.vy = Math.min(p.vy, 1.2); // slide down slowly!
            
            if (inputs.jump && !prevJump) {
              p.vy = jumpForce * 0.9;
              p.vx = isWallLeft ? 5.5 : -5.5; // kick off wall!
              for (let k = 0; k < 6; k++) {
                spawnParticle(p.x + (isWallLeft ? -6 : 6), p.y - 9, Math.random() * 2 - 1, Math.random() * -3, '#71717a', 4, 15, 'ash');
              }
              onShowNotification(`🧗 WALL JUMP TRAVERSAL!`, 'info');
            }
          }
        }

        // Spirit Dash Ability
        const dashCooldown = isP1 ? dashCooldownP1Ref : dashCooldownP2Ref;
        if (dashCooldown.current > 0) {
          dashCooldown.current--;
        }
        if (inputs.dash && dashCooldown.current === 0 && unlockedAbilities.includes('dash')) {
          dashCooldown.current = 45; // 0.75 second cooldown
          p.vx = p.facingLeft ? -13.5 : 13.5;
          p.vy = 0; // perfectly flat horizontal dash!
          onShowNotification(`⚡ SPIRIT DASH!`, 'info');
          for (let k = 0; k < 12; k++) {
            spawnParticle(
              p.x,
              p.y - 9,
              (Math.random() * 4 - 2) - p.vx * 0.1,
              (Math.random() * 4 - 2),
              isP1 ? '#fbbf24' : '#22d3ee',
              5,
              15,
              'sparkle'
            );
          }
        }

        // Record jump input state for single frame detection
        if (isP1) prevJumpP1Ref.current = inputs.jump;
        else prevJumpP2Ref.current = inputs.jump;

        // --- PLATFORMER COLLISION RESOLUTION (AABB) ---
        // Horizontal move and check
        p.x += p.vx;
        resolveCollisions(p, 'x', roomSeed);

        // Vertical move and check
        p.y += p.vy;
        p.isGrounded = false;
        resolveCollisions(p, 'y', roomSeed);

        // Hazard core overlaps (Lava)
        if (currentBlockInfo.block.type === 'lava') {
          // Melted/Ignited: Trigger respawn to last safe checkpoint
          p.x = networkManager.roomState?.lastSaveX || 200;
          p.y = (networkManager.roomState?.lastSaveY || -100) - 10;
          p.vx = 0;
          p.vy = 0;
          onShowNotification('Searing lava vaporized your energy fields! Respawned at safe rest.', 'warning');
          // Snap camera instantly to avoid panning lag
          cameraRef.current.x = p.x;
          cameraRef.current.y = p.y - 9;
          // Spawn fiery eruption sparks
          for (let k = 0; k < 12; k++) {
            spawnParticle(p.x, p.y, (Math.random() * 6 - 3), (Math.random() * -6), '#ef4444', 6, 40, 'spark');
          }
        }

        // --- GRAPPLING HOOK LOGIC ---
        if (inputs.grapple) {
          if (!p.grapplingTo) {
            // Find closest grapple anchor point within 180px radius
            const closest = findClosestGrapplePoint(p.x, p.y, roomSeed);
            if (closest) {
              p.grapplingTo = closest;
              onShowNotification('Tether attached to glowing crystal anchor!', 'info');
            }
          }
        } else {
          p.grapplingTo = null;
        }

        // Grappling Hook constraints pull
        if (p.grapplingTo) {
          const g = p.grapplingTo;
          const dx = g.x - p.x;
          const dy = g.y - p.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist > 20) {
            // Pull player towards anchor
            const force = 0.45;
            p.vx += (dx / dist) * force;
            p.vy += (dy / dist) * force;
          }
        }
      };

      // Perform updates
      if (isSinglePlayerModeRef.current) {
        const activeId = activePlayerIdRef.current;
        const activeP = activeId === 'player1' ? p1Ref.current : p2Ref.current;
        const companionP = activeId === 'player1' ? p2Ref.current : p1Ref.current;

        // 1. Get primary inputs from Player 1 controls (WASD/Space/E + Touch overrides)
        const primaryInputs = { ...inputsRef.current.p1 };
        if (touchJoystickRef.current.x < -0.2) primaryInputs.left = true;
        if (touchJoystickRef.current.x > 0.2) primaryInputs.right = true;
        if (touchJoystickRef.current.y < -0.2) {
          primaryInputs.up = true;
          primaryInputs.jump = true; // Drag up on joystick jumps!
        }
        if (touchJoystickRef.current.y > 0.2) primaryInputs.down = true;
        if (touchButtonsRef.current.left) primaryInputs.left = true;
        if (touchButtonsRef.current.right) primaryInputs.right = true;
        if (touchButtonsRef.current.up) primaryInputs.up = true;
        if (touchButtonsRef.current.down) primaryInputs.down = true;
        if (touchButtonsRef.current.jump) primaryInputs.jump = true;
        if (touchButtonsRef.current.grapple) primaryInputs.grapple = true;
        if (touchButtonsRef.current.run) primaryInputs.run = true;

        // 2. Update active player with standard platformer physics
        updatePlayerPhysics(activeP, primaryInputs);

        // 3. Update companion AI stance logic
        if (companionStanceRef.current === 'anchor') {
          companionP.vx = 0;
          companionP.vy = 0;
          // Spawn gorgeous floating protective crystals around anchored players
          if (Math.random() < 0.15) {
            const auraColor = companionP.id === 'player1' ? '#fbbf24' : '#22d3ee';
            spawnParticle(
              companionP.x + (Math.random() * 24 - 12),
              companionP.y - 9 + (Math.random() * 24 - 12),
              (Math.random() * 0.4 - 0.2),
              (Math.random() * -0.4 - 0.1),
              auraColor,
              3,
              40,
              'sparkle'
            );
          }
        } else {
          // Follow AI mode: float smoothly like a ghost/spirit orb towards active player
          const dx = activeP.x - companionP.x;
          const dy = activeP.y - companionP.y;
          const dist = Math.sqrt(dx * dx + dy * dy);

          if (dist > 90) {
            // Apply organic floating slide force
            const force = 0.15;
            companionP.vx += (dx / dist) * force;
            companionP.vy += (dy / dist) * force;

            // Limit speed so they don't slingshot violently
            const maxCompanionSpeed = 4.2;
            const spd = Math.sqrt(companionP.vx * companionP.vx + companionP.vy * companionP.vy);
            if (spd > maxCompanionSpeed) {
              companionP.vx = (companionP.vx / spd) * maxCompanionSpeed;
              companionP.vy = (companionP.vy / spd) * maxCompanionSpeed;
            }
          } else {
            // Decelerate smoothly to hover nearby
            companionP.vx *= 0.88;
            companionP.vy *= 0.88;
          }

          // Apply position update directly (glide mode skips terrain collision to prevent getting stuck in tight spots!)
          companionP.x += companionP.vx;
          companionP.y += companionP.vy;

          // Animate small trailing follow spark particles
          if (Math.random() < 0.12) {
            const glowColor = companionP.id === 'player1' ? '#fbbf24' : '#22d3ee';
            spawnParticle(companionP.x, companionP.y - 9, 0, 0.4, glowColor, 4, 30, 'bubble');
          }

          // Quantum Leap: if they get too far (e.g. > 380px), teleport close
          if (dist > 380) {
            companionP.x = activeP.x - (activeP.facingLeft ? -80 : 80);
            companionP.y = activeP.y - 20;
            companionP.vx = activeP.vx;
            companionP.vy = activeP.vy;

            // Teleport sparkle burst
            for (let k = 0; k < 12; k++) {
              spawnParticle(
                companionP.x + (Math.random() * 20 - 10),
                companionP.y + (Math.random() * 20 - 10),
                (Math.random() * 2 - 1),
                (Math.random() * 2 - 1),
                companionP.id === 'player1' ? '#fbbf24' : '#22d3ee',
                4.5,
                20,
                'sparkle'
              );
            }
          }
        }
      } else {
        // Multi-player or Local Sandbox code (the original loops!)
        if (isSolLocal) {
          // Merge Touch joystick variables with keyboard vectors
          const p1Inputs = { ...inputsRef.current.p1 };
          if (touchJoystickRef.current.x < -0.2) p1Inputs.left = true;
          if (touchJoystickRef.current.x > 0.2) p1Inputs.right = true;
          if (touchJoystickRef.current.y < -0.2) {
            p1Inputs.up = true;
            p1Inputs.jump = true; // Drag up on joystick jumps!
          }
          if (touchJoystickRef.current.y > 0.2) p1Inputs.down = true;
          if (touchButtonsRef.current.left) p1Inputs.left = true;
          if (touchButtonsRef.current.right) p1Inputs.right = true;
          if (touchButtonsRef.current.up) p1Inputs.up = true;
          if (touchButtonsRef.current.down) p1Inputs.down = true;
          if (touchButtonsRef.current.jump) p1Inputs.jump = true;
          if (touchButtonsRef.current.grapple) p1Inputs.grapple = true;
          if (touchButtonsRef.current.run) p1Inputs.run = true;

          updatePlayerPhysics(p1Ref.current, p1Inputs);
        }

        if (isLunaLocal) {
          // If in multiplayer, local controls either Player 1 or 2. If sandbox, controls both.
          const p2Inputs = isSandboxMode ? inputsRef.current.p2 : inputsRef.current.p1;
          // Apply touch joystick overrides to second player as well if they are the local actor
          if (!isSandboxMode) {
            if (touchJoystickRef.current.x < -0.2) p2Inputs.left = true;
            if (touchJoystickRef.current.x > 0.2) p2Inputs.right = true;
            if (touchJoystickRef.current.y < -0.2) {
              p2Inputs.up = true;
              p2Inputs.jump = true; // Drag up on joystick jumps!
            }
            if (touchJoystickRef.current.y > 0.2) p2Inputs.down = true;
            if (touchButtonsRef.current.left) p2Inputs.left = true;
            if (touchButtonsRef.current.right) p2Inputs.right = true;
            if (touchButtonsRef.current.up) p2Inputs.up = true;
            if (touchButtonsRef.current.down) p2Inputs.down = true;
            if (touchButtonsRef.current.jump) p2Inputs.jump = true;
            if (touchButtonsRef.current.grapple) p2Inputs.grapple = true;
            if (touchButtonsRef.current.run) p2Inputs.run = true;
          }
          updatePlayerPhysics(p2Ref.current, p2Inputs);
        }
      }

      // --- ADVENTURE GAMEPLAY: PROJECTILES, TRAPS, AGGRESSIVE MONSTERS & REGIONS ---
      const p1 = p1Ref.current;
      const p2 = p2Ref.current;
      const nodes = chainNodesRef.current;
      
      // A. Dynamic Region and Summit Boss Summon Trigger
      const avgY = (p1.y + p2.y) / 2;
      if (avgY < -2300 && bossRef.current.type === 'none') {
        bossRef.current = {
          type: 'Sovereign Kaelen',
          hp: 120,
          maxHp: 120,
          x: (p1.x + p2.x) / 2,
          y: avgY - 180,
          vx: 0,
          vy: 0,
          attackTimer: 0,
          stateTimer: 0,
          phase: 1,
        };
        onShowNotification(`🚨 CHALICE SUMMIT: THE MAIN VILLAIN "KAELEN" WAITS AT THE TOP! 🚨`, 'warning');
      }

      // B. AI Companion Autopilot Shoot support
      if (isSinglePlayerModeRef.current) {
        const activeId = activePlayerIdRef.current;
        const companionP = activeId === 'player1' ? p2 : p1;
        const activeP = activeId === 'player1' ? p1 : p2;
        
        // Shoot nearest monster
        let nearestMonster: any = null;
        let minDist = 280;
        monstersRef.current.forEach((m) => {
          const d = Math.sqrt((m.x - companionP.x) ** 2 + (m.y - companionP.y) ** 2);
          if (d < minDist) {
            minDist = d;
            nearestMonster = m;
          }
        });

        if (nearestMonster) {
          fireProjectile(companionP.id as 'player1' | 'player2', nearestMonster.x, nearestMonster.y);
        } else {
          // If the active player is paralyzed, shoot the trap covering them to save them!
          const activeParalysis = paralysisStateRef.current[activeId];
          if (activeParalysis.type) {
            fireProjectile(companionP.id as 'player1' | 'player2', activeP.x, activeP.y - 9);
          }
        }
      }

      // C. Spawning Cooperative Hidden Traps under players
      if (Math.random() < 0.0035 && trapsRef.current.length < 3) {
        const targetP = Math.random() < 0.5 ? p1 : p2;
        const tx = targetP.x + (Math.random() * 240 - 120);
        // Scan downwards to place trap on a solid block
        for (let ty = targetP.y - 30; ty < targetP.y + 100; ty += 10) {
          const { block } = getBlockAtWorldCoords(tx, ty, roomSeed);
          if (block.type === 'solid') {
            const trapTypes: ('grass' | 'rock' | 'frost')[] = ['grass', 'rock', 'frost'];
            const chosenType = trapTypes[Math.floor(Math.random() * trapTypes.length)];
            trapsRef.current.push({
              id: Math.random().toString(),
              x: tx,
              y: ty - 12,
              type: chosenType,
              hp: 20,
              maxHp: 20,
              radius: 16,
              triggered: false,
            });
            break;
          }
        }
      }

      // D. Update and Trigger Traps
      const activeTraps = trapsRef.current;
      for (let i = activeTraps.length - 1; i >= 0; i--) {
        const t = activeTraps[i];
        if (!t.triggered) {
          const d1 = Math.sqrt((t.x - p1.x) ** 2 + (t.y - p1.y) ** 2);
          const d2 = Math.sqrt((t.x - p2.x) ** 2 + (t.y - p2.y) ** 2);
          
          if (d1 < 18) {
            t.triggered = true;
            paralysisStateRef.current.player1 = { type: t.type, timer: 0, hp: 20 };
            onShowNotification(`🚨 SOL IS SNAG-PARALYZED BY ${t.type.toUpperCase()}! Partner must shoot or drag chain to rescue!`, 'warning');
            shakeXRef.current = 6;
            shakeYRef.current = 6;
            for (let k = 0; k < 12; k++) {
              spawnParticle(p1.x, p1.y - 9, Math.random() * 4 - 2, Math.random() * -4, t.type === 'grass' ? '#22c55e' : t.type === 'rock' ? '#78716c' : '#22d3ee', 4, 25, 'ash');
            }
          } else if (d2 < 18) {
            t.triggered = true;
            paralysisStateRef.current.player2 = { type: t.type, timer: 0, hp: 20 };
            onShowNotification(`🚨 LUNA IS SNAG-PARALYZED BY ${t.type.toUpperCase()}! Partner must shoot or drag chain to rescue!`, 'warning');
            shakeXRef.current = 6;
            shakeYRef.current = 6;
            for (let k = 0; k < 12; k++) {
              spawnParticle(p2.x, p2.y - 9, Math.random() * 4 - 2, Math.random() * -4, t.type === 'grass' ? '#22c55e' : t.type === 'rock' ? '#78716c' : '#22d3ee', 4, 25, 'ash');
            }
          }
        }
      }

      // E. Cooperative Liberation checks (Chain Friction or Projectiles)
      ['player1', 'player2'].forEach((role) => {
        const rId = role as 'player1' | 'player2';
        const pState = rId === 'player1' ? p1 : p2;
        const paralysis = paralysisStateRef.current[rId];
        
        if (paralysis.type) {
          paralysis.timer++;
          
          // 1. Partner Projectiles hits
          const activeProj = playerProjectilesRef.current;
          for (let j = activeProj.length - 1; j >= 0; j--) {
            const pr = activeProj[j];
            if (pr.owner !== rId) { // fired by partner
              const distToP = Math.sqrt((pr.x - pState.x) ** 2 + (pr.y - (pState.y - 9)) ** 2);
              if (distToP < 25) {
                paralysis.hp -= 8;
                activeProj.splice(j, 1); // delete projectile
                for (let k = 0; k < 8; k++) {
                  spawnParticle(pState.x, pState.y - 9, Math.random() * 3 - 1.5, Math.random() * -3, '#eab308', 3, 15, 'sparkle');
                }
                onShowNotification(`💥 Target Break! ${paralysis.type.toUpperCase()} Trap HP: ${Math.ceil(paralysis.hp)}`, 'info');
                break;
              }
            }
          }

          // 2. Tether chain dragging friction
          for (let nIdx = 0; nIdx < nodes.length; nIdx++) {
            const nDist = Math.sqrt((nodes[nIdx].x - pState.x) ** 2 + (nodes[nIdx].y - (pState.y - 9)) ** 2);
            if (nDist < 25) {
              paralysis.hp -= 0.6; // damage per frame
              if (Math.random() < 0.15) {
                spawnParticle(pState.x, pState.y - 9, Math.random() * 2 - 1, Math.random() * -2, '#c084fc', 3.5, 10, 'sparkle');
              }
            }
          }

          // Liberate!
          if (paralysis.hp <= 0 || paralysis.timer > 900) {
            onShowNotification(`🎉 FREED! Team coordination shattered the ${paralysis.type.toUpperCase()} trap!`, 'success');
            for (let k = 0; k < 15; k++) {
              spawnParticle(pState.x, pState.y - 9, Math.random() * 6 - 3, Math.random() * -5, '#3b82f6', 4.5, 30, 'sparkle');
            }
            paralysis.type = null;
            paralysis.hp = 20;

            // Clear visual trap node
            const tIdx = activeTraps.findIndex(t => t.triggered && Math.abs(t.x - pState.x) < 40);
            if (tIdx !== -1) {
              activeTraps.splice(tIdx, 1);
            }
          }
        }
      });

      // F. Update Player Projectiles (Homing steering)
      const projList = playerProjectilesRef.current;
      for (let i = projList.length - 1; i >= 0; i--) {
        const pr = projList[i];

        // Dynamic steering towards closest monster or boss core
        let targetM = null;
        let minDist = Infinity;
        monstersRef.current.forEach((m) => {
          const d = Math.sqrt((m.x - pr.x) ** 2 + (m.y - pr.y) ** 2);
          if (d < minDist) {
            minDist = d;
            targetM = m;
          }
        });
        const boss = bossRef.current;
        if (boss && boss.type !== 'none') {
          const d = Math.sqrt((boss.x - pr.x) ** 2 + (boss.y - pr.y) ** 2);
          if (d < minDist) {
            minDist = d;
            targetM = boss;
          }
        }

        if (targetM && minDist < 600) {
          const targetX = (targetM as any).x;
          const targetY = (targetM as any).y;
          const dx = targetX - pr.x;
          const dy = targetY - pr.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist > 0) {
            const desVx = (dx / dist) * 8.5;
            const desVy = (dy / dist) * 8.5;
            // Guide velocity smoothly for curved targeting trajectories
            pr.vx = pr.vx * 0.82 + desVx * 0.18;
            pr.vy = pr.vy * 0.82 + desVy * 0.18;
          }
        }

        pr.x += pr.vx;
        pr.y += pr.vy;
        pr.life++;

        if (Math.random() < 0.3) {
          spawnParticle(pr.x, pr.y, pr.vx * -0.2, pr.vy * -0.2, pr.color, 3, 10, 'sparkle');
        }

        const { block } = getBlockAtWorldCoords(pr.x, pr.y, roomSeed);
        if (block.type === 'solid' || block.type === 'ice' || block.type === 'vine') {
          for (let k = 0; k < 6; k++) {
            spawnParticle(pr.x, pr.y, Math.random() * 4 - 2, Math.random() * -3, pr.color, 3.5, 12, 'ash');
          }
          projList.splice(i, 1);
          continue;
        }

        if (pr.life >= pr.maxLife) {
          projList.splice(i, 1);
        }
      }

      // G. Spawning Random Aggressive Monsters (Increased density for high-difficulty!)
      if (Math.random() < 0.035 && monstersRef.current.length < 15) {
        const targetP = Math.random() < 0.5 ? p1 : p2;
        const spawnX = targetP.x + (Math.random() < 0.5 ? -350 : 350);
        const spawnY = targetP.y - (120 + Math.random() * 120);
        
        const mTypes = ['shadow_sentinel', 'frost_phantom', 'magma_bat', 'crystal_golem', 'void_spectre'];
        const chosenMType = mTypes[Math.floor(Math.random() * mTypes.length)];
        const mColors: Record<string, string> = {
          shadow_sentinel: '#c084fc',
          frost_phantom: '#38bdf8',
          magma_bat: '#f97316',
          crystal_golem: '#fbbf24',
          void_spectre: '#ec4899'
        };
        
        monstersRef.current.push({
          id: Math.random().toString(),
          x: spawnX,
          y: spawnY,
          vx: 0,
          vy: 0,
          hp: 15,
          maxHp: 15,
          type: chosenMType,
          color: mColors[chosenMType] || '#c084fc',
          attackTimer: Math.floor(Math.random() * 100),
        });
      }

      // H. Update Aggressive Monsters & Damage Resolve
      const mList = monstersRef.current;
      for (let i = mList.length - 1; i >= 0; i--) {
        const m = mList[i];
        const d1 = Math.sqrt((p1.x - m.x) ** 2 + (p1.y - m.y) ** 2);
        const d2 = Math.sqrt((p2.x - m.x) ** 2 + (p2.y - m.y) ** 2);
        const targetP = d1 < d2 ? p1 : p2;
        const tdx = targetP.x - m.x;
        const tdy = targetP.y - m.y;
        const dist = Math.sqrt(tdx * tdx + tdy * tdy);

        if (dist > 32) {
          m.vx += (tdx / dist) * 0.14;
          m.vy += (tdy / dist) * 0.14;
        }
        m.vx *= 0.92;
        m.vy *= 0.92;
        m.x += m.vx;
        m.y += m.vy;

        // Attack patterns
        m.attackTimer++;
        if (m.attackTimer > 150) {
          m.attackTimer = 0;
          // Spawn debris projectile shot towards player
          debrisRef.current.push({
            id: Math.random().toString(),
            x: m.x,
            y: m.y,
            vx: (tdx / dist) * 4.8,
            vy: (tdy / dist) * 4.8,
            type: m.type === 'frost_phantom' ? 'ice_spike' : m.type === 'magma_bat' ? 'meteor' : m.type === 'crystal_golem' ? 'crystal_shard' : m.type === 'void_spectre' ? 'shadow_pulse' : 'rock',
            color: m.color,
            radius: 5,
          });
        }

        // Projectile collisions
        const activeProj = playerProjectilesRef.current;
        for (let j = activeProj.length - 1; j >= 0; j--) {
          const pr = activeProj[j];
          const distToM = Math.sqrt((pr.x - m.x) ** 2 + (pr.y - m.y) ** 2);
          if (distToM < 18) {
            m.hp -= 5;
            activeProj.splice(j, 1);
            for (let k = 0; k < 6; k++) {
              spawnParticle(m.x, m.y, Math.random() * 4 - 2, Math.random() * -4, pr.color, 3, 15, 'sparkle');
            }
          }
        }

        // Holy Chain instant purification!
        for (let nIdx = 0; nIdx < nodes.length; nIdx++) {
          const nDist = Math.sqrt((nodes[nIdx].x - m.x) ** 2 + (nodes[nIdx].y - m.y) ** 2);
          if (nDist < 26) {
            m.hp = 0; // INSTANTLY ELIMINATE THE MONSTER!
            // Spawn tons of holy sparkle particles!
            for (let k = 0; k < 18; k++) {
              spawnParticle(m.x, m.y, Math.random() * 8 - 4, Math.random() * -6, '#ffffff', 5, 25, 'sparkle');
              spawnParticle(m.x, m.y, Math.random() * 8 - 4, Math.random() * -6, '#fbbf24', 4.5, 20, 'sparkle');
            }
            break;
          }
        }

        // Death
        if (m.hp <= 0) {
          for (let k = 0; k < 12; k++) {
            spawnParticle(m.x, m.y, Math.random() * 6 - 3, Math.random() * -6, m.color, 4.5, 20, 'sparkle');
          }
          onUpdateQuestProgressRef.current?.('shards', 1);
          onShowNotification(`✨ MONSTER PURIFIED! Relic shard retrieved.`, 'success');
          mList.splice(i, 1);
        }
      }

      // 2. CHAIN PHYSICS (VERLET TETHER SIMULATION & JOINT CONSTRAINTS)
      if (nodes.length > 0) {
        // Pin ends to Player 1 and Player 2 centers (torso level)
        const p1Center = { x: p1.x, y: p1.y - 9 };
        const p2Center = { x: p2.x, y: p2.y - 9 };

        nodes[0].x = p1Center.x;
        nodes[0].y = p1Center.y;
        nodes[nodes.length - 1].x = p2Center.x;
        nodes[nodes.length - 1].y = p2Center.y;

        // Verlet Integration for internal points
        for (let i = 1; i < nodes.length - 1; i++) {
          const n = nodes[i];
          const vx = (n.x - n.oldX) * 0.96; // low friction rope air resistance
          const vy = (n.y - n.oldY) * 0.96;

          n.oldX = n.x;
          n.oldY = n.y;

          n.x += vx;
          n.y += vy + 0.15; // light gravity on rope strand
        }

        // Satisfy distance constraints (relaxation)
        const targetLinkLength = maxChainLength / (chainPointsCount - 1);
        for (let step = 0; step < 6; step++) {
          // Pin ends again to ensure absolute anchor stiffness
          nodes[0].x = p1Center.x;
          nodes[0].y = p1Center.y;
          nodes[nodes.length - 1].x = p2Center.x;
          nodes[nodes.length - 1].y = p2Center.y;

          for (let i = 0; i < nodes.length - 1; i++) {
            const nA = nodes[i];
            const nB = nodes[i + 1];

            const dx = nB.x - nA.x;
            const dy = nB.y - nA.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const diff = targetLinkLength - dist;
            const percent = (diff / dist) * 0.5;

            const offsetX = dx * percent;
            const offsetY = dy * percent;

            // Move both nodes to restore dynamic link length
            if (i > 0) {
              nA.x -= offsetX;
              nA.y -= offsetY;
            }
            if (i + 1 < nodes.length - 1) {
              nB.x += offsetX;
              nB.y += offsetY;
            }
          }
        }
      }

      // --- TAUT CHAIN MAXIMUM LENGTH PULL PHYSICS ---
      const dx = p2.x - p1.x;
      const dy = (p2.y - 9) - (p1.y - 9);
      const dist = Math.sqrt(dx * dx + dy * dy);

      // Expand maximum chain length dynamically when climbing or moving upwards so players can scale cliffs easily!
      const isAscending = p1.vy < 0 || p2.vy < 0 || inputsRef.current.p1.up || inputsRef.current.p2.up || inputsRef.current.p1.jump || inputsRef.current.p2.jump;
      const currentMaxChain = isAscending ? maxChainLength * 2.8 : maxChainLength;

      if (dist > currentMaxChain) {
        const excess = dist - currentMaxChain;
        // Pull spring force constant
        const pullFactor = 0.085;
        const forceX = (dx / dist) * excess * pullFactor;
        const forceY = (dy / dist) * excess * pullFactor;

        if (isSinglePlayerModeRef.current) {
          // Single-player mode:
          // Active player is completely unhindered and never yanked back by a following companion!
          // Instead, the following companion gets smoothly pulled directly to remain within range.
          const activeId = activePlayerIdRef.current;
          if (companionStanceRef.current === 'follow') {
            if (activeId === 'player1') {
              p2.x -= forceX;
              p2.y -= forceY;
              p2.vx = p1.vx;
              p2.vy = p1.vy;
            } else {
              p1.x += forceX;
              p1.y += forceY;
              p1.vx = p2.vx;
              p1.vy = p2.vy;
            }
          } else {
            // Anchor mode: companion is anchored as a grapple pivot, so normal tension applies to active player
            if (activeId === 'player1') {
              p1.vx += forceX;
              p1.vy += forceY;
            } else {
              p2.vx -= forceX;
              p2.vy -= forceY;
            }
          }
        } else {
          // Multi-player or Local Sandbox code: traditional physical link constraints
          const isP1Anchored = p1.grapplingTo !== null || p1.isGrounded;
          const isP2Anchored = p2.grapplingTo !== null || p2.isGrounded;

          if (isP1Anchored && !isP2Anchored) {
            if (isLunaLocal) {
              p2.vx -= forceX;
              p2.vy -= forceY;
            }
          } else if (!isP1Anchored && isP2Anchored) {
            if (isSolLocal) {
              p1.vx += forceX;
              p1.vy += forceY;
            }
          } else {
            if (isSolLocal) {
              p1.vx += forceX * 0.5;
              p1.vy += forceY * 0.5;
            }
            if (isLunaLocal) {
              p2.vx -= forceX * 0.5;
              p2.vy -= forceY * 0.5;
            }
          }
        }

        // Element-Chain sweeps: when chain is stretched taut, test intersections
        if (activeElement === 'fire') {
          // Sweep the midpoint coordinates to melt meltable ice or burn combustible vines!
          for (let i = 1; i < nodes.length - 1; i += 2) {
            const node = nodes[i];
            const { block } = getBlockAtWorldCoords(node.x, node.y, roomSeed);
            if (block.type === 'ice') {
              setBlockAtWorldCoords(node.x, node.y, 'empty', 'none', roomSeed);
              onShowNotification('Searing fire-chain instantly melted frozen ice barrier!', 'success');
              for (let k = 0; k < 8; k++) {
                spawnParticle(node.x, node.y, Math.random() * 4 - 2, Math.random() * -4, '#38bdf8', 4, 30, 'bubble');
              }
            } else if (block.type === 'vine') {
              setBlockAtWorldCoords(node.x, node.y, 'empty', 'none', roomSeed);
              onShowNotification('Fire chain burned away wild briar vines!', 'success');
              for (let k = 0; k < 8; k++) {
                spawnParticle(node.x, node.y, Math.random() * 2 - 1, Math.random() * -2, '#ef4444', 3, 20, 'ash');
              }
            }
          }
        } else if (activeElement === 'ice') {
          // Freeze swimmable water or toxic currents
          for (let i = 1; i < nodes.length - 1; i += 2) {
            const node = nodes[i];
            const { block } = getBlockAtWorldCoords(node.x, node.y, roomSeed);
            if (block.type === 'water') {
              setBlockAtWorldCoords(node.x, node.y, 'ice', 'ice', roomSeed);
              onShowNotification('Glacial chain solidified rushing rapids into safe walkable ice!', 'success');
              for (let k = 0; k < 6; k++) {
                spawnParticle(node.x, node.y, Math.random() * 3 - 1.5, Math.random() * -2, '#a5f3fc', 5, 25, 'snow');
              }
            }
          }
        } else if (activeElement === 'electricity') {
          // Power electrical conduit nodes in ruins
          for (let i = 1; i < nodes.length - 1; i += 2) {
            const node = nodes[i];
            const { block } = getBlockAtWorldCoords(node.x, node.y, roomSeed);
            if (block.type === 'conduit') {
              // Trigger conduction spark and unlock nearby doors via world interactions
              const key = `ruins_door_${Math.floor(node.x / 400)}`;
              if (!networkManager.roomState?.worldInteractions[key]) {
                networkManager.send({
                  type: 'interact-world',
                  payload: { key, val: true },
                });
                onShowNotification('Electrical chain energized conduits! Stone door slide-opened.', 'success');
              }
              if (Math.random() < 0.3) {
                spawnParticle(node.x, node.y, Math.random() * 6 - 3, Math.random() * 6 - 3, '#fbbf24', 5, 20, 'sparkle');
              }
            }
          }
        } else if (activeElement === 'nature') {
          // Grow vines on solid vertical surfaces to facilitate climbing
          for (let i = 1; i < nodes.length - 1; i += 2) {
            const node = nodes[i];
            const { block } = getBlockAtWorldCoords(node.x, node.y, roomSeed);
            if (block.type === 'solid') {
              // try to grow a vine on empty space directly beneath it
              const { block: below } = getBlockAtWorldCoords(node.x, node.y + 40, roomSeed);
              if (below.type === 'empty') {
                setBlockAtWorldCoords(node.x, node.y + 40, 'vine', 'nature', roomSeed);
                onShowNotification('Sprout chain generated climbing vines along stone cliff!', 'success');
              }
            }
          }
        }
      }

      // 3. RETRIEVE HOVER / INTERACTIVE ALERTS (NEAR SHRINES, CAMPFIRES, LORE)
      detectInteractivePrompts(isSolLocal ? p1 : p2, roomSeed);

      // 3.5 Spawning magical cosmetic trails if the shards quest is completed!
      const shardsQuestCompleted = questsRef.current?.find((q) => q.id === 'shards')?.completed;
      if (shardsQuestCompleted) {
        const activeId = isSinglePlayerModeRef.current ? activePlayerIdRef.current : myId;
        const activePlayer = activeId === 'player1' ? p1 : p2;
        if (Math.abs(activePlayer.vx) > 0.5 || Math.abs(activePlayer.vy) > 0.5) {
          if (Math.random() < 0.25) {
            spawnParticle(
              activePlayer.x + (Math.random() * 8 - 4),
              activePlayer.y - 9 + (Math.random() * 8 - 4),
              (Math.random() * 1.5 - 0.75) - activePlayer.vx * 0.15,
              (Math.random() * 1.5 - 0.75) - activePlayer.vy * 0.15,
              '#c084fc',
              4,
              25,
              'sparkle'
            );
          }
        }
      }

      // 4. BROADCAST PHYSICS COORDINATES TO NETWORK (THROTTLED/EVERY ENGINE TICK)
      if (!isSandboxMode && networkManager.playerId) {
        const localPlayer = networkManager.playerId === 'player1' ? p1 : p2;
        networkManager.syncPosition(
          localPlayer.x,
          localPlayer.y,
          localPlayer.vx,
          localPlayer.vy,
          localPlayer.isGrounded,
          localPlayer.facingLeft,
          localPlayer.grapplingTo,
          localPlayer.isSaving,
          localPlayer.cosmeticId
        );
      }

      // 5. CAMERA VIEWPORT locked exactly on the active player (always centered on active character, no offsets, no deadzones)
      const activeId = isSinglePlayerModeRef.current ? activePlayerIdRef.current : myId;
      const activePlayer = activeId === 'player1' ? p1 : p2;
      cameraRef.current.x = activePlayer.x;
      cameraRef.current.y = activePlayer.y - 9;

      // Check Sky/Core explorer quests progress
      if (activePlayer.y < -400) {
        onUpdateQuestProgressRef.current?.('sky', 1);
      }
      if (activePlayer.y > 300) {
        onUpdateQuestProgressRef.current?.('deep', 1);
      }

      // --- WORLD EVENT PROCESSORS & DYNAMIC PHYSICS TICK ---
      const ev = worldEventRef.current;
      if (ev.status === 'active') {
        ev.timer++;
        
        // Screenshake matching disaster type intensity
        if (ev.type === 'earthquake' || ev.type === 'eruption' || ev.type === 'collapse') {
          shakeXRef.current = (Math.random() - 0.5) * 4.5 * ev.intensity;
          shakeYRef.current = (Math.random() - 0.5) * 4.5 * ev.intensity;
        }

        // Spawn dangerous debris from sky
        if (Math.random() < 0.12 * ev.intensity) {
          let debrisType = 'rock';
          let color = '#78716c';
          if (ev.type === 'eruption') {
            debrisType = 'meteor';
            color = '#ef4444';
          } else if (ev.type === 'storm') {
            debrisType = 'ice_spike';
            color = '#38bdf8';
          }
          
          debrisRef.current.push({
            id: Math.random().toString(),
            x: cameraRef.current.x + (Math.random() * 600 - 300),
            y: cameraRef.current.y - 300,
            vy: 3 + Math.random() * 4,
            vx: ev.type === 'storm' ? -2 - Math.random() * 2 : (Math.random() * 2 - 1),
            type: debrisType,
            color,
            radius: 5 + Math.random() * 8,
          });
        }

        // Spawn guardian monsters near the active player
        if (monstersRef.current.length < 5 && Math.random() < 0.015) {
          monstersRef.current.push({
            id: Math.random().toString(),
            x: activePlayer.x + (Math.random() * 400 - 200),
            y: activePlayer.y - 120,
            vx: Math.random() * 2 - 1,
            vy: 0,
            hp: 15,
            maxHp: 15,
            type: 'crystal_shadow',
            color: '#a855f7',
          });
        }

        // Auto-end event when duration expires
        if (ev.timer >= ev.duration) {
          ev.status = 'idle';
          ev.type = 'none';
          onShowNotification(`🎉 Disaster Event Subsided! The environment is calm once more.`, 'success');
          shakeXRef.current = 0;
          shakeYRef.current = 0;
        }
      }

      // Update Falling Hazard Debris
      const debris = debrisRef.current;
      for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i];
        d.x += d.vx;
        d.y += d.vy;

        // Block colliders
        const bInfo = getBlockAtWorldCoords(d.x, d.y, roomSeed);
        if (bInfo.block.type === 'solid' || bInfo.block.type === 'grapple') {
          for (let k = 0; k < 6; k++) {
            spawnParticle(d.x, d.y, Math.random() * 4 - 2, Math.random() * -3, d.color, 4, 15, 'ash');
          }
          debris.splice(i, 1);
          continue;
        }

        // Player colliders (Chain shields absorb damage beautifully)
        const p1Dist = Math.sqrt((d.x - p1.x) ** 2 + (d.y - (p1.y - 9)) ** 2);
        const p2Dist = Math.sqrt((d.x - p2.x) ** 2 + (d.y - (p2.y - 9)) ** 2);
        if (p1Dist < d.radius + 10 || p2Dist < d.radius + 10) {
          shakeXRef.current = (Math.random() - 0.5) * 8;
          shakeYRef.current = (Math.random() - 0.5) * 8;
          onShowNotification(`💥 Searing debris dissolved against the tether chain field!`, 'warning');
          for (let k = 0; k < 12; k++) {
            spawnParticle(d.x, d.y, Math.random() * 6 - 3, Math.random() * -4, '#fbbf24', 5, 25, 'sparkle');
          }
          debris.splice(i, 1);
        }
      }


      // Update Giant World Boss
      const boss = bossRef.current;
      if (boss.type !== 'none') {
        boss.attackTimer++;
        boss.stateTimer++;

        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2 - 80; // orbit above player midpoint

        const bdx = midX - boss.x;
        const bdy = midY - boss.y;
        const bdist = Math.sqrt(bdx*bdx + bdy*bdy);

        if (bdist > 10) {
          boss.vx += (bdx / bdist) * 0.15;
          boss.vy += (bdy / bdist) * 0.15;
        }
        boss.vx *= 0.94;
        boss.vy *= 0.94;
        boss.x += boss.vx;
        boss.y += boss.vy;

        // Launch projectile attack bursts
        if (boss.attackTimer > 150) {
          boss.attackTimer = 0;
          onShowNotification(`🔥 BOSS ${boss.type.toUpperCase()} LAUNCHES CRYSTAL SHARD CURRENTS!`, 'warning');
          for (let k = 0; k < 6; k++) {
            debrisRef.current.push({
              id: Math.random().toString(),
              x: boss.x + (Math.random() * 80 - 40),
              y: boss.y + 20,
              vy: 4 + Math.random() * 2,
              vx: Math.random() * 6 - 3,
              type: 'crystal_spike',
              color: '#f43f5e',
              radius: 6,
            });
          }
        }

        // Damage Boss: wrapping the tether chain directly around the boss core deals critical damage!
        for (let nIdx = 0; nIdx < nodes.length; nIdx++) {
          const nDist = Math.sqrt((nodes[nIdx].x - boss.x) ** 2 + (nodes[nIdx].y - boss.y) ** 2);
          if (nDist < 35) {
            boss.hp -= 0.28; // damage per frame of chain friction
            if (Math.random() < 0.2) {
              spawnParticle(boss.x, boss.y, Math.random() * 6 - 3, Math.random() * -6, '#ec4899', 5, 20, 'sparkle');
            }
          }
        }

        if (boss.hp <= 0) {
          onShowNotification(`🏆 EPIC VICTORY: ANCIENT ${boss.type.toUpperCase()} HAS BEEN VANQUISHED!`, 'success');
          for (let k = 0; k < 35; k++) {
            spawnParticle(boss.x, boss.y, Math.random() * 12 - 6, Math.random() * -12, '#3b82f6', 8, 50, 'sparkle');
          }
          boss.type = 'none';
          
          // Grant majestic cosmetic overrides!
          p1.cosmeticId = 'wings';
          p2.cosmeticId = 'halo';
          onShowNotification(`✨ ANCIENT ARTIFACTS CLAIMED: SOL RECEIVED COSMIC WINGS AND LUNA RECEIVED SHIELD HALO!`, 'success');
        }
      }

      // 6. RENDER CANVAS SCENE
      ctx.save();
      // High-res retina context adjust
      ctx.scale(window.devicePixelRatio, window.devicePixelRatio);

      // Clean background matching biome of central camera viewpoint
      const centralChunkInfo = getBlockAtWorldCoords(cameraRef.current.x, cameraRef.current.y, roomSeed);
      const currentBiome = getBiomeForChunk(
        Math.floor(cameraRef.current.x / (16 * BLOCK_SIZE)),
        Math.floor(cameraRef.current.y / (16 * BLOCK_SIZE)),
        roomSeed
      );

      drawBackground(ctx, width, height, currentBiome);

      // APPLY ZOOM AND TRANSLATION
      const currentZoom = zoomRef.current;
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(currentZoom, currentZoom);
      ctx.translate(-cameraRef.current.x, -cameraRef.current.y);

      // Generate ambient weather particles with respect to zoomed viewport bounds
      spawnAmbientWeather(cameraRef.current.x, cameraRef.current.y, currentBiome, width / currentZoom, height / currentZoom);

      // Draw procedural chunks visible in viewport bounds
      const halfVisibleWidth = (width / 2) / currentZoom;
      const halfVisibleHeight = (height / 2) / currentZoom;
      const minCX = Math.floor((cameraRef.current.x - halfVisibleWidth) / (16 * BLOCK_SIZE));
      const maxCX = Math.floor((cameraRef.current.x + halfVisibleWidth) / (16 * BLOCK_SIZE));
      const minCY = Math.floor((cameraRef.current.y - halfVisibleHeight) / (16 * BLOCK_SIZE));
      const maxCY = Math.floor((cameraRef.current.y + halfVisibleHeight) / (16 * BLOCK_SIZE));

      for (let cx = minCX; cx <= maxCX; cx++) {
        for (let cy = minCY; cy <= maxCY; cy++) {
          drawChunk(ctx, cx, cy, roomSeed);
        }
      }

      // Draw interactive wires/switches connections lines
      drawWorldDynamicGates(ctx, roomSeed);

      // Draw magical physics chain
      drawMagicalChain(ctx, activeElement);

      // Draw players
      drawPlayerCharacter(ctx, p1, 'player1');
      drawPlayerCharacter(ctx, p2, 'player2');

      // Draw Player Projectiles
      playerProjectilesRef.current.forEach((pr) => {
        ctx.save();
        ctx.shadowBlur = 12;
        ctx.shadowColor = pr.color;
        ctx.fillStyle = pr.color;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, pr.radius, 0, Math.PI * 2);
        ctx.fill();
        
        // Inner white shine
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(pr.x - 1.5, pr.y - 1.5, pr.radius * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // Draw Hidden Ground Traps
      trapsRef.current.forEach((t) => {
        if (t.triggered) return; // Drawn on the player instead!
        
        ctx.save();
        // Subtle visual shimmer hint when players get close
        const isNearSol = Math.sqrt((t.x - p1.x) ** 2 + (t.y - p1.y) ** 2) < 60;
        const isNearLuna = Math.sqrt((t.x - p2.x) ** 2 + (t.y - p2.y) ** 2) < 60;
        
        if (isNearSol || isNearLuna) {
          ctx.shadowBlur = 8;
          ctx.shadowColor = t.type === 'grass' ? '#22c55e' : t.type === 'rock' ? '#a8a29e' : '#22d3ee';
          ctx.fillStyle = t.type === 'grass' ? 'rgba(34, 197, 94, 0.35)' : t.type === 'rock' ? 'rgba(168, 162, 158, 0.35)' : 'rgba(34, 211, 238, 0.35)';
          ctx.beginPath();
          ctx.ellipse(t.x, t.y, 8 + Math.sin(Date.now() * 0.01) * 3, 4, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      });

      // --- DRAW GUARD MONSTERS ---
      monstersRef.current.forEach((m) => {
        ctx.save();
        ctx.translate(m.x, m.y);
        
        // Floating hover motion
        const floatOffset = Math.sin(Date.now() / 150) * 3;
        
        ctx.shadowBlur = 12;
        ctx.shadowColor = m.color;
        ctx.fillStyle = m.color;
        ctx.strokeStyle = m.color;
        ctx.lineWidth = 1.5;

        if (m.type === 'shadow_sentinel') {
          // Floating sentinel eye
          ctx.beginPath();
          ctx.ellipse(0, -6 + floatOffset, 10, 6, 0, 0, Math.PI * 2);
          ctx.fill();
          // Glowing center pupil
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(0, -6 + floatOffset, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#1e1b4b';
          ctx.beginPath();
          ctx.arc(0, -6 + floatOffset, 1.5, 0, Math.PI * 2);
          ctx.fill();
          // Orbiting micro sparks
          const angle = (Date.now() / 300) % (Math.PI * 2);
          ctx.fillStyle = m.color;
          ctx.beginPath();
          ctx.arc(Math.cos(angle) * 14, -6 + floatOffset + Math.sin(angle) * 6, 2, 0, Math.PI * 2);
          ctx.fill();
        } else if (m.type === 'frost_phantom') {
          // Frost Crystal / Star shape
          ctx.beginPath();
          for (let k = 0; k < 8; k++) {
            const angle = (k * Math.PI) / 4 + (Date.now() / 1000);
            const len = k % 2 === 0 ? 12 : 6;
            const x = Math.cos(angle) * len;
            const y = Math.sin(angle) * len - 6 + floatOffset;
            if (k === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.fill();
          // Inner core
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(0, -6 + floatOffset, 3, 0, Math.PI * 2);
          ctx.fill();
        } else if (m.type === 'magma_bat') {
          // Fiery magma bat with flapping wings
          const flap = Math.sin(Date.now() / 80) * 10;
          ctx.beginPath();
          ctx.arc(0, -6 + floatOffset, 6, 0, Math.PI * 2);
          ctx.fill();
          // Left Wing
          ctx.beginPath();
          ctx.moveTo(-4, -6 + floatOffset);
          ctx.quadraticCurveTo(-12, -14 + flap, -16, -6 + floatOffset);
          ctx.quadraticCurveTo(-10, -2 + flap, -4, -6 + floatOffset);
          ctx.fill();
          // Right Wing
          ctx.beginPath();
          ctx.moveTo(4, -6 + floatOffset);
          ctx.quadraticCurveTo(12, -14 + flap, 16, -6 + floatOffset);
          ctx.quadraticCurveTo(10, -2 + flap, 4, -6 + floatOffset);
          ctx.fill();
          // Glowing fire core
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.arc(0, -6 + floatOffset, 2.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (m.type === 'crystal_golem') {
          // Chunk hexagonal crystal stone
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const angle = (k * Math.PI) / 3;
            const x = Math.cos(angle) * 9;
            const y = Math.sin(angle) * 9 - 6 + floatOffset;
            if (k === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.fill();
          // Shining reflections
          ctx.strokeStyle = '#ffffff';
          ctx.beginPath();
          ctx.moveTo(-4, -9 + floatOffset);
          ctx.lineTo(4, -3 + floatOffset);
          ctx.stroke();
        } else if (m.type === 'void_spectre') {
          // Pulsating pink sphere void cloud
          const pulse = Math.sin(Date.now() / 120) * 2;
          ctx.beginPath();
          ctx.arc(0, -6 + floatOffset, 8 + pulse, 0, Math.PI * 2);
          ctx.fill();
          // Darker inner core
          ctx.fillStyle = '#311042';
          ctx.beginPath();
          ctx.arc(0, -6 + floatOffset, 5, 0, Math.PI * 2);
          ctx.fill();
          // Glowing center point
          ctx.fillStyle = '#fdf2f8';
          ctx.beginPath();
          ctx.arc(0, -6 + floatOffset, 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Fallback Sharp crystal diamond
          ctx.beginPath();
          ctx.moveTo(0, -14 + floatOffset);
          ctx.lineTo(8, -6 + floatOffset);
          ctx.lineTo(0, 2 + floatOffset);
          ctx.lineTo(-8, -6 + floatOffset);
          ctx.closePath();
          ctx.fill();
        }
        
        // Compact guardian health bar
        ctx.fillStyle = 'rgba(12, 10, 9, 0.75)';
        ctx.fillRect(-10, -22, 20, 3);
        ctx.fillStyle = m.color;
        ctx.fillRect(-10, -22, (m.hp / m.maxHp) * 20, 3);
        
        ctx.restore();
      });

      // --- DRAW FALLING HAZARD DEBRIS ---
      debrisRef.current.forEach((d) => {
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.fillStyle = d.color;
        ctx.shadowBlur = 8;
        ctx.shadowColor = d.color;
        
        ctx.beginPath();
        if (d.type === 'meteor' || d.type === 'rock') {
          ctx.arc(0, 0, d.radius, 0, Math.PI * 2);
        } else {
          // Sharp falling icicle spike
          ctx.moveTo(0, -d.radius);
          ctx.lineTo(d.radius / 2, d.radius);
          ctx.lineTo(-d.radius / 2, d.radius);
          ctx.closePath();
        }
        ctx.fill();
        ctx.restore();
      });

      // --- DRAW WORLD BOSS ---
      if (boss.type !== 'none') {
        ctx.save();
        ctx.translate(boss.x, boss.y);
        
        const pulse = Math.sin(Date.now() / 120) * 4;
        ctx.shadowBlur = 24;
        ctx.shadowColor = '#ec4899';
        ctx.fillStyle = '#db2777';
        
        // Central giant monolithic crystal shard
        ctx.beginPath();
        ctx.moveTo(0, -45 + pulse);
        ctx.lineTo(25, -15 + pulse);
        ctx.lineTo(15, 25 + pulse);
        ctx.lineTo(0, 45 + pulse);
        ctx.lineTo(-15, 25 + pulse);
        ctx.lineTo(-25, -15 + pulse);
        ctx.closePath();
        ctx.fill();
        
        // Two orbiting satellite shards
        ctx.fillStyle = '#f43f5e';
        const orbitAngle = Date.now() / 400;
        const ox1 = Math.cos(orbitAngle) * 45;
        const oy1 = Math.sin(orbitAngle) * 20;
        ctx.beginPath();
        ctx.arc(ox1, oy1, 7, 0, Math.PI * 2);
        ctx.fill();
        
        const ox2 = Math.cos(orbitAngle + Math.PI) * 45;
        const oy2 = Math.sin(orbitAngle + Math.PI) * 20;
        ctx.beginPath();
        ctx.arc(ox2, oy2, 7, 0, Math.PI * 2);
        ctx.fill();
        
        // White-hot core energy eye
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, -10 + pulse, 5, 0, Math.PI * 2);
        ctx.fill();
        
        // Ancient boss HP overlay bar
        ctx.fillStyle = 'rgba(12, 10, 9, 0.85)';
        ctx.fillRect(-40, -60, 80, 6);
        ctx.fillStyle = '#f43f5e';
        ctx.fillRect(-40, -60, (boss.hp / boss.maxHp) * 80, 6);
        
        // Display tag text
        ctx.fillStyle = '#fca5a5';
        ctx.font = "bold 8px 'JetBrains Mono', monospace";
        ctx.textAlign = 'center';
        ctx.fillText(`ANCIENT ${boss.type.toUpperCase()}`, 0, -68);
        
        ctx.restore();
      }

      // Draw visual particles
      updateAndDrawParticles(ctx);

      ctx.restore(); // Restore zoom/translate
      ctx.restore(); // Restore devicePixelRatio save

      // Real-time Mini Militia style radar/minimap overlay
      ctx.save();
      ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
      drawMiniMilitiaMinimap(ctx, width, height, roomSeed);
      drawHUDAndIndicators(ctx, width, height);
      ctx.restore();

      localFrameId = requestAnimationFrame(loop);
    };

    localFrameId = requestAnimationFrame(loop);
    gameLoopRef.current = localFrameId;

    return () => {
      if (gameLoopRef.current) {
        cancelAnimationFrame(gameLoopRef.current);
      }
      resizeObserver.disconnect();
    };
  }, [isSandboxMode]);

  // AABB Collision resolver
  const resolveCollisions = (p: PlayerState, axis: 'x' | 'y', seed: number) => {
    const halfW = 6;
    const heightH = 18; // logical player dimension: 12w x 18h (extremely small and nimble like Pokemon)

    const left = p.x - halfW;
    const right = p.x + halfW;
    const top = p.y - heightH;
    const bottom = p.y;

    // Check corners bounding box
    const checkPoints =
      axis === 'x'
        ? [
            { x: left, y: top + 2 },
            { x: left, y: p.y - 4 },
            { x: left, y: bottom - 1 },
            { x: right, y: top + 2 },
            { x: right, y: p.y - 4 },
            { x: right, y: bottom - 1 },
          ]
        : [
            { x: left + 1, y: top },
            { x: right - 1, y: top },
            { x: left + 1, y: bottom },
            { x: right - 1, y: bottom },
          ];

    for (const pt of checkPoints) {
      const { block, bx, by, cx, cy } = getBlockAtWorldCoords(pt.x, pt.y, seed);

      // Check if gate is locked
      const isGate = block.type === 'gate';
      const gateKey = `ruins_door_${cx}`;
      const isGateLocked = isGate && !networkManager.roomState?.worldInteractions[gateKey];

      if (block.type === 'solid' || block.type === 'ice' || isGateLocked) {
        // Resolve collision
        if (axis === 'x') {
          if (p.vx > 0) {
            // moving right, align player to left edge of block
            const blockLeft = (cx * 16 + bx) * BLOCK_SIZE;
            p.x = blockLeft - halfW - 0.1;
          } else if (p.vx < 0) {
            // moving left, align to right edge
            const blockRight = (cx * 16 + bx + 1) * BLOCK_SIZE;
            p.x = blockRight + halfW + 0.1;
          }
          p.vx = 0;
          break;
        } else {
          if (p.vy > 0) {
            // moving down, land on top of block
            const blockTop = (cy * 16 + by) * BLOCK_SIZE;
            p.y = blockTop - 0.1;
            p.isGrounded = true;
          } else if (p.vy < 0) {
            // moving up, hit ceiling
            const blockBottom = (cy * 16 + by + 1) * BLOCK_SIZE;
            p.y = blockBottom + heightH + 0.1;
          }
          p.vy = 0;
          break;
        }
      }
    }
  };

  // Find closest crystal anchor to latch onto
  const findClosestGrapplePoint = (px: number, py: number, seed: number): Vector2D | null => {
    let closest: Vector2D | null = null;
    let minDist = 220; // range limit

    // Search 3x3 chunks surrounding player
    const centerCX = Math.floor(px / (16 * BLOCK_SIZE));
    const centerCY = Math.floor(py / (16 * BLOCK_SIZE));

    for (let cx = centerCX - 1; cx <= centerCX + 1; cx++) {
      for (let cy = centerCY - 1; cy <= centerCY + 1; cy++) {
        const chunk = getChunkCached(cx, cy, seed);
        for (let y = 0; y < 16; y++) {
          for (let x = 0; x < 16; x++) {
            if (chunk.blocks[y][x].type === 'grapple') {
              const gx = (cx * 16 + x) * BLOCK_SIZE + BLOCK_SIZE / 2;
              const gy = (cy * 16 + y) * BLOCK_SIZE + BLOCK_SIZE / 2;
              const dx = gx - px;
              const dy = gy - py;
              const dist = Math.sqrt(dx * dx + dy * dy);
              if (dist < minDist) {
                minDist = dist;
                closest = { x: gx, y: gy };
              }
            }
          }
        }
      }
    }
    return closest;
  };

  // Interactive blocks overlap checking (Campfires, Shrines, Lore Pedestals)
  const detectInteractivePrompts = (activePlayer: PlayerState, seed: number) => {
    const px = activePlayer.x;
    const py = activePlayer.y;

    const pxBlock = Math.floor(px / BLOCK_SIZE);
    const pyBlock = Math.floor((py - 16) / BLOCK_SIZE);

    const cx = Math.floor(pxBlock / 16);
    const cy = Math.floor(pyBlock / 16);
    const bx = ((pxBlock % 16) + 16) % 16;
    const by = ((pyBlock % 16) + 16) % 16;

    const chunk = getChunkCached(cx, cy, seed);
    const block = chunk.blocks[by][bx];

    if (block.type === 'campfire') {
      const isOtherSaving = networkManager.playerId === 'player1' ? p2Ref.current.isSaving : p1Ref.current.isSaving;
      const label = isOtherSaving
        ? 'Rest & Save (Partner is Waiting!) - Press W/Up'
        : 'Rest at Safe Campfire (Both players must sit) - Press W/Up';

      setActivePrompt(label);
      activePromptActionRef.current = () => {
        // Send save packet
        networkManager.send({
          type: 'trigger-save',
          payload: { x: px, y: py },
        });
        activePlayer.isSaving = true;
        onUpdateQuestProgressRef.current?.('rest', 1);
        onShowNotification('Waiting for partner to sit and resting...', 'info');
      };
    } else if (block.type === 'shrine') {
      // Shrines let you select/unlock elemental infusions
      const availableElements: ElementType[] = ['fire', 'water', 'ice', 'electricity', 'nature', 'wind'];
      const nextElement = availableElements[Math.floor(Math.random() * availableElements.length)];

      setActivePrompt(`Unlock Elemental Infusion (${nextElement.toUpperCase()}) - Press W/Up`);
      activePromptActionRef.current = () => {
        // Sync active element
        networkManager.send({
          type: 'set-element',
          payload: { element: nextElement },
        });
        onShowNotification(`Chain infused with the sacred Power of ${nextElement.toUpperCase()}!`, 'success');

        // Spawn a burst of element sparkles
        for (let k = 0; k < 15; k++) {
          spawnParticle(px, py - 20, Math.random() * 8 - 4, Math.random() * -8, getElementColor(nextElement), 5, 45, 'sparkle');
        }
      };
    } else if (block.type === 'lore') {
      // Lore pedestals
      const loreKeys = Object.keys(LORE_ITEMS);
      // Select a deterministic lore item based on coordinates
      const loreId = loreKeys[Math.abs(cx * cy + bx) % loreKeys.length];
      const lore = LORE_ITEMS[loreId];

      setActivePrompt(`Inspect Glowing Glyph - Press W/Up`);
      activePromptActionRef.current = () => {
        onLoreDiscovered(lore.title, lore.text);
        networkManager.send({
          type: 'discover-lore',
          payload: { loreId },
        });
      };
    } else {
      setActivePrompt(null);
      activePromptActionRef.current = null;
    }
  };

  // Background visual drawers
  const drawBackground = (ctx: CanvasRenderingContext2D, width: number, height: number, biome: BiomeType) => {
    const grad = ctx.createLinearGradient(0, 0, 0, height);

    if (biome === 'forest') {
      grad.addColorStop(0, '#0f2415');
      grad.addColorStop(1, '#08120a');
    } else if (biome === 'ice') {
      grad.addColorStop(0, '#06172a');
      grad.addColorStop(1, '#02070f');
    } else if (biome === 'volcano') {
      grad.addColorStop(0, '#1c0301');
      grad.addColorStop(1, '#050000');
    } else if (biome === 'crystal') {
      grad.addColorStop(0, '#150f24');
      grad.addColorStop(1, '#05030a');
    } else if (biome === 'ruins') {
      grad.addColorStop(0, '#131518');
      grad.addColorStop(1, '#07080a');
    } else if (biome === 'desert') {
      grad.addColorStop(0, '#241a0b');
      grad.addColorStop(1, '#0d0a04');
    } else {
      // Sky islands or wind
      grad.addColorStop(0, '#0b132b');
      grad.addColorStop(1, '#1c2541');
    }

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Draw ambient background hills/clouds
    ctx.save();
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc((width * 0.3 * i) + 100, height * 0.7, 180, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  // Draw blocks of a single Chunk
  const drawChunk = (ctx: CanvasRenderingContext2D, cx: number, cy: number, seed: number) => {
    const chunk = getChunkCached(cx, cy, seed);
    const startX = cx * 16 * BLOCK_SIZE;
    const startY = cy * 16 * BLOCK_SIZE;

    ctx.save();

    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const block = chunk.blocks[y][x];
        if (block.type === 'empty') continue;

        const bx = startX + x * BLOCK_SIZE;
        const by = startY + y * BLOCK_SIZE;

        switch (block.type) {
          case 'solid':
            ctx.fillStyle = getBiomeSolidColor(chunk.biome);
            ctx.fillRect(bx, by, BLOCK_SIZE, BLOCK_SIZE);
            // Block bevel/border
            ctx.strokeStyle = 'rgba(0,0,0,0.2)';
            ctx.strokeRect(bx, by, BLOCK_SIZE, BLOCK_SIZE);

            // Lush Organic Grass Cap (Mini Militia design!)
            const isTopEmpty = y === 0 || 
              !chunk.blocks[y - 1] || 
              !chunk.blocks[y - 1][x] || 
              chunk.blocks[y - 1][x].type === 'empty' || 
              chunk.blocks[y - 1][x].type === 'vine';
            if (isTopEmpty) {
              let capColor = '#22c55e'; // default forest green
              if (chunk.biome === 'ice') capColor = '#ffffff'; // snow
              else if (chunk.biome === 'volcano') capColor = '#b91c1c'; // basalt lava-ash
              else if (chunk.biome === 'crystal') capColor = '#d8b4fe'; // purple glowing crystal spores
              else if (chunk.biome === 'desert') capColor = '#ca8a04'; // golden sands
              else if (chunk.biome === 'ruins') capColor = '#65a30d'; // viney ruins moss

              ctx.fillStyle = capColor;
              ctx.fillRect(bx, by, BLOCK_SIZE, 5);

              // Draw some small hanging grass strands/roots
              ctx.beginPath();
              ctx.moveTo(bx, by + 5);
              ctx.lineTo(bx + 6, by + 10);
              ctx.lineTo(bx + 12, by + 5);
              ctx.lineTo(bx + 18, by + 12);
              ctx.lineTo(bx + 24, by + 5);
              ctx.lineTo(bx + 30, by + 9);
              ctx.lineTo(bx + 36, by + 5);
              ctx.lineTo(bx + BLOCK_SIZE, by + 5);
              ctx.lineTo(bx + BLOCK_SIZE, by);
              ctx.lineTo(bx, by);
              ctx.closePath();
              ctx.fill();
            }
            break;

          case 'ice':
            ctx.fillStyle = 'rgba(125, 211, 252, 0.75)';
            ctx.fillRect(bx, by, BLOCK_SIZE, BLOCK_SIZE);
            // shining highlight line
            ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
            ctx.fillRect(bx + 4, by + 4, BLOCK_SIZE - 8, 4);
            break;

          case 'water':
            ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
            ctx.fillRect(bx, by, BLOCK_SIZE, BLOCK_SIZE);
            break;

          case 'lava':
            ctx.fillStyle = '#ef4444';
            ctx.fillRect(bx, by, BLOCK_SIZE, BLOCK_SIZE);
            // molten glowing animation spots
            if (Math.random() < 0.15) {
              ctx.fillStyle = '#f97316';
              ctx.fillRect(bx + Math.random() * 24, by + Math.random() * 24, 6, 6);
            }
            break;

          case 'vine':
            // Draw botanical vine strands
            ctx.strokeStyle = '#22c55e';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(bx + BLOCK_SIZE / 2, by);
            ctx.lineTo(bx + BLOCK_SIZE / 2, by + BLOCK_SIZE);
            ctx.stroke();
            // leaves
            ctx.fillStyle = '#15803d';
            ctx.beginPath();
            ctx.arc(bx + BLOCK_SIZE / 2 - 6, by + 12, 4, 0, Math.PI * 2);
            ctx.arc(bx + BLOCK_SIZE / 2 + 6, by + 24, 4, 0, Math.PI * 2);
            ctx.fill();
            break;

          case 'grapple':
            // Draw beautiful glowing grapple anchors
            ctx.save();
            ctx.fillStyle = '#a855f7';
            ctx.shadowBlur = 10;
            ctx.shadowColor = '#c084fc';
            ctx.beginPath();
            ctx.arc(bx + BLOCK_SIZE / 2, by + BLOCK_SIZE / 2, 8, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.strokeRect(bx + 12, by + 12, 16, 16);
            ctx.restore();
            break;

          case 'conduit':
            // Ancient ruins copper circuit blocks
            ctx.fillStyle = '#d97706';
            ctx.fillRect(bx + 12, by + 12, 16, 16);
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 2;
            ctx.strokeRect(bx + 8, by + 8, 24, 24);
            break;

          case 'bouncy':
            // Mushroom top bouncy
            ctx.fillStyle = '#10b981';
            ctx.fillRect(bx, by + 16, BLOCK_SIZE, 24);
            ctx.fillStyle = '#ec4899';
            ctx.beginPath();
            ctx.arc(bx + BLOCK_SIZE / 2, by + 16, 14, Math.PI, 0);
            ctx.fill();
            break;

          case 'fan':
            // Draw a spinning wind fan
            ctx.fillStyle = '#475569';
            ctx.fillRect(bx + 4, by + 28, BLOCK_SIZE - 8, 12);
            // spinning blades
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(bx + BLOCK_SIZE / 2, by + 28);
            ctx.lineTo(bx + BLOCK_SIZE / 2 + Math.sin(Date.now() * 0.05) * 12, by + 28 + Math.cos(Date.now() * 0.05) * 12);
            ctx.stroke();
            break;

          case 'campfire':
            // Glowing campfire
            ctx.fillStyle = '#78350f';
            ctx.fillRect(bx + 8, by + 30, 24, 10);
            // glowing animated flames
            ctx.fillStyle = Math.random() < 0.5 ? '#f97316' : '#ef4444';
            ctx.beginPath();
            ctx.moveTo(bx + 10, by + 30);
            ctx.lineTo(bx + 20, by + 6 + Math.random() * 10);
            ctx.lineTo(bx + 30, by + 30);
            ctx.fill();
            // resting particles
            if (Math.random() < 0.1) {
              spawnParticle(bx + 20, by + 20, Math.random() * 1 - 0.5, -2, '#ea580c', 4, 30, 'ash');
            }
            break;

          case 'shrine':
            // Sacred standing elemental shrine pedestal
            ctx.fillStyle = '#334155';
            ctx.fillRect(bx + 4, by + 20, BLOCK_SIZE - 8, 20);
            ctx.fillStyle = '#64748b';
            ctx.fillRect(bx + 12, by + 4, 16, 16);
            // floating glowing element sphere
            ctx.save();
            ctx.shadowBlur = 12;
            ctx.shadowColor = '#38bdf8';
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(bx + BLOCK_SIZE / 2, by - 6 + Math.sin(Date.now() * 0.005) * 4, 8, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            break;

          case 'lore':
            // Glowing glyph lore pillar
            ctx.fillStyle = '#1e293b';
            ctx.fillRect(bx + 10, by + 8, 20, 32);
            // glyph symbols inside
            ctx.strokeStyle = '#c084fc';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(bx + 15, by + 16);
            ctx.lineTo(bx + 25, by + 16);
            ctx.moveTo(bx + 20, by + 12);
            ctx.lineTo(bx + 20, by + 24);
            ctx.stroke();
            break;

          case 'gate':
            // Ancient solid sliding ruins stone gate
            ctx.fillStyle = '#4b5563';
            ctx.fillRect(bx, by, BLOCK_SIZE, BLOCK_SIZE);
            // lock emblem
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 3;
            ctx.strokeRect(bx + 10, by + 10, 20, 20);
            break;

          default:
            break;
        }
      }
    }

    // --- PROCEDURALLY SPAWNED CRYSTAL SHARDS ---
    // Deterministic position per chunk
    const shardX = Math.abs((cx * 7 + cy * 13) % 14) + 1; // 1 to 14
    const shardY = Math.abs((cx * 17 + cy * 51) % 14) + 1; // 1 to 14
    const block = chunk.blocks[shardY]?.[shardX];
    const belowBlock = chunk.blocks[shardY + 1]?.[shardX];
    
    // Check if it's placed on solid ground
    if (block && block.type === 'empty' && belowBlock && belowBlock.type === 'solid') {
      const crystalKey = `${cx}_${cy}_${shardX}_${shardY}`;
      
      if (!collectedCrystalsRef.current.has(crystalKey)) {
        const bx = startX + shardX * BLOCK_SIZE + BLOCK_SIZE / 2;
        const by = startY + shardY * BLOCK_SIZE + BLOCK_SIZE - 4;
        
        ctx.save();
        ctx.shadowBlur = 12;
        ctx.shadowColor = '#d8b4fe'; // purple aura
        ctx.fillStyle = '#a855f7'; // purple crystal
        ctx.strokeStyle = '#f472b6'; // pink edges
        ctx.lineWidth = 1.5;
        
        ctx.beginPath();
        ctx.moveTo(bx, by - 12); // top point
        ctx.lineTo(bx + 6, by - 4); // right point
        ctx.lineTo(bx + 3, by); // bottom right
        ctx.lineTo(bx - 3, by); // bottom left
        ctx.lineTo(bx - 6, by - 4); // left point
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        
        // Render small magical sparkle on top
        if (Math.random() < 0.15) {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(bx + (Math.random() * 8 - 4), by - 6 + (Math.random() * 8 - 4), 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        
        // Collide with active player!
        const activeId = isSinglePlayerModeRef.current ? activePlayerIdRef.current : (networkManager.playerId || 'player1');
        const activePlayer = activeId === 'player1' ? p1Ref.current : p2Ref.current;
        
        const distSq = Math.pow(activePlayer.x - bx, 2) + Math.pow((activePlayer.y - 9) - (by - 6), 2);
        if (distSq < 256) { // 16px radius collision range
          collectedCrystalsRef.current.add(crystalKey);
          onUpdateQuestProgressRef.current?.('shards', 1);
          onShowNotification('🌟 Collected a glowing Magic Shard!', 'success');
          
          // Spawn beautiful burst particles
          for (let k = 0; k < 10; k++) {
            spawnParticle(bx, by - 6, (Math.random() * 6 - 3), (Math.random() * -6), '#c084fc', 5, 30, 'sparkle');
          }
        }
      }
    }

    ctx.restore();
  };

  // Connect wires and active doors animations
  const drawWorldDynamicGates = (ctx: CanvasRenderingContext2D, seed: number) => {
    // Check if ruins doors are active and draw glowing connection wires
    const myId = networkManager.playerId || 'player1';
    const isGateOpen = networkManager.roomState?.worldInteractions[`ruins_door_${myId}`] || false;
  };

  // Draw physics-based ropes connecting players
  const drawMagicalChain = (ctx: CanvasRenderingContext2D, element: ElementType) => {
    const nodes = chainNodesRef.current;
    if (nodes.length === 0) return;

    ctx.save();

    // Determine shadow glowing color based on active elements
    const col = getElementColor(element);
    
    // Draw outer glow glow beam
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y);
    for (let i = 1; i < nodes.length; i++) {
      ctx.lineTo(nodes[i].x, nodes[i].y);
    }
    ctx.strokeStyle = col;
    ctx.lineWidth = element !== 'none' ? 9 : 5;
    ctx.shadowBlur = element !== 'none' ? 18 : 6;
    ctx.shadowColor = col;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Draw middle intense core beam
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y);
    for (let i = 1; i < nodes.length; i++) {
      ctx.lineTo(nodes[i].x, nodes[i].y);
    }
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = element !== 'none' ? 3.5 : 2;
    ctx.shadowBlur = 0;
    ctx.stroke();

    // Draw little chain link loops or sparkles along nodes
    ctx.fillStyle = element !== 'none' ? col : '#ffffff';
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      ctx.beginPath();
      // Add pulsing wave offset
      const pulse = Math.sin(Date.now() * 0.01 + i) * 1.5;
      ctx.arc(n.x, n.y, 3 + pulse, 0, Math.PI * 2);
      ctx.fill();

      // Emit floating chain particles
      if (element !== 'none' && Math.random() < 0.04) {
        spawnParticle(n.x, n.y, Math.random() * 1 - 0.5, Math.random() * -1.5, col, 3, 20, 'sparkle');
      }
    }

    ctx.restore();
  };

  // Draw individual player avatar
  const drawPlayerCharacter = (ctx: CanvasRenderingContext2D, p: PlayerState, role: 'player1' | 'player2') => {
    const isP1 = role === 'player1';
    const coreColor = isP1 ? '#fbbf24' : '#22d3ee'; // Gold vs Cyan
    const width = 12;
    const height = 18;

    ctx.save();

    // Draw grappling hook rope if active
    if (p.grapplingTo) {
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.9)';
      ctx.lineWidth = 2.5;
      ctx.shadowBlur = 10;
      ctx.shadowColor = '#c084fc';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 9);
      ctx.lineTo(p.grapplingTo.x, p.grapplingTo.y);
      ctx.stroke();
    }

    // Body shadow
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, width / 2, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Idle/moving breathing scale
    const isMoving = Math.abs(p.vx) > 0.15;
    const isAirborne = !p.isGrounded;
    const breathe = isAirborne ? 1.0 : 1.0 + Math.sin(Date.now() * 0.009 + (isP1 ? 0 : Math.PI)) * 0.04;
    
    const restScaleY = p.isSaving ? 0.65 : breathe;
    const yOffset = p.isSaving ? height * 0.3 : 0;
    
    const topY = p.y - height * restScaleY + yOffset;
    const midY = p.y - (height * restScaleY) / 2 + yOffset;

    // Draw cosmetic feather wings BEFORE body (behind player)
    const skyQuestCompleted = questsRef.current?.find((q) => q.id === 'sky')?.completed;
    if (p.cosmeticId === 'feather' || skyQuestCompleted) {
      ctx.save();
      ctx.fillStyle = 'rgba(96, 165, 250, 0.85)';
      ctx.shadowBlur = 8;
      ctx.shadowColor = '#60a5fa';
      // Left wing
      ctx.beginPath();
      ctx.ellipse(p.x - width / 2 - 2, midY, width * 0.6, 4, -Math.PI / 6, 0, Math.PI * 2);
      ctx.fill();
      // Right wing
      ctx.beginPath();
      ctx.ellipse(p.x + width / 2 + 2, midY, width * 0.6, 4, Math.PI / 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Jetpack backpack on the back
    ctx.save();
    ctx.fillStyle = '#475569'; // metal pack
    ctx.strokeStyle = coreColor;
    ctx.lineWidth = 1.2;
    const packWidth = width * 0.25;
    const packHeight = height * 0.45;
    const packX = p.facingLeft ? p.x + width / 2 - 1 : p.x - width / 2 - packWidth + 1;
    ctx.beginPath();
    ctx.roundRect(packX, midY - packHeight / 2, packWidth, packHeight, 2);
    ctx.fill();
    ctx.stroke();

    // Jetpack engine flame particles if flying up or hovering
    if (p.vy < -0.5 || (isMoving && Math.random() < 0.2)) {
      ctx.fillStyle = isP1 ? '#f97316' : '#22d3ee';
      ctx.shadowBlur = 8;
      ctx.shadowColor = ctx.fillStyle;
      ctx.beginPath();
      ctx.moveTo(packX + packWidth / 2 - 2, midY + packHeight / 2);
      ctx.lineTo(packX + packWidth / 2, midY + packHeight / 2 + 7 + Math.random() * 5);
      ctx.lineTo(packX + packWidth / 2 + 2, midY + packHeight / 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Draw main character body (glowing Aura suit)
    ctx.fillStyle = coreColor;
    ctx.shadowBlur = 12;
    ctx.shadowColor = coreColor;
    ctx.beginPath();
    ctx.roundRect(p.x - width / 2, topY, width, height * restScaleY, 7);
    ctx.fill();

    // Sleek glossy chest plate accent
    ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.beginPath();
    ctx.roundRect(p.x - width / 4, midY - 2, width / 2, 5, 2);
    ctx.fill();

    // Animated Visor
    ctx.save();
    ctx.fillStyle = '#0f172a'; // deep onyx visor
    ctx.strokeStyle = isP1 ? '#fcd34d' : '#67e8f9';
    ctx.lineWidth = 1.2;
    const visorW = width * 0.55;
    const visorH = height * 0.22;
    const visorX = p.facingLeft ? p.x - width * 0.55 - 1 : p.x + 1;
    const visorY = topY + height * 0.22;
    ctx.beginPath();
    ctx.roundRect(visorX, visorY, visorW, visorH, 3);
    ctx.fill();
    ctx.stroke();

    // Glossy shine diagonal in visor
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath();
    ctx.moveTo(visorX + 1.5, visorY + 0.5);
    ctx.lineTo(visorX + 4, visorY + 0.5);
    ctx.lineTo(visorX + 2, visorY + visorH - 0.5);
    ctx.lineTo(visorX + 0.5, visorY + visorH - 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Animated legs
    ctx.save();
    ctx.strokeStyle = coreColor;
    ctx.lineWidth = width * 0.16;
    ctx.lineCap = 'round';
    
    const swing = isMoving ? Math.sin(Date.now() * 0.015) * 4 : 0;
    
    if (isAirborne) {
      // spread legs
      ctx.beginPath();
      // left leg
      ctx.moveTo(p.x - width * 0.25, p.y - 3);
      ctx.lineTo(p.x - width * 0.4, p.y + 1);
      // right leg
      ctx.moveTo(p.x + width * 0.25, p.y - 3);
      ctx.lineTo(p.x + width * 0.4, p.y + 1);
      ctx.stroke();
    } else {
      // grounded walking swing legs
      ctx.beginPath();
      // left leg
      ctx.moveTo(p.x - width * 0.2, p.y - 3);
      ctx.lineTo(p.x - width * 0.2 + swing, p.y);
      // right leg
      ctx.moveTo(p.x + width * 0.2, p.y - 3);
      ctx.lineTo(p.x + width * 0.2 - swing, p.y);
      ctx.stroke();
    }
    ctx.restore();

    // Draw Thruster energy bar below feet
    const energyVal = isP1 ? jetpackP1Ref.current : jetpackP2Ref.current;
    if (energyVal < 100) {
      const barW = 22;
      const barH = 4;
      const bx_start = p.x - barW / 2;
      const by_start = p.y + 7;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.fillRect(bx_start, by_start, barW, barH);
      ctx.fillStyle = isP1 ? '#fbbf24' : '#22d3ee';
      ctx.fillRect(bx_start, by_start, barW * (energyVal / 100), barH - 1);
    }

    // Render cosmetics and completed quest rewards on top of head
    ctx.save();
    const headTopX = p.x;
    const headTopY = topY - 1;

    // Check completed quest rewards
    const deepQuestCompleted = questsRef.current?.find((q) => q.id === 'deep')?.completed;
    const restQuestCompleted = questsRef.current?.find((q) => q.id === 'rest')?.completed;

    // Draw HALO (from Deep/Core quest or if explicitly selected)
    if (p.cosmeticId === 'halo' || deepQuestCompleted) {
      ctx.save();
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.95)';
      ctx.lineWidth = 2.5;
      ctx.shadowBlur = 10;
      ctx.shadowColor = '#e879f9';
      ctx.beginPath();
      // pulsating floating halo
      const hHover = Math.sin(Date.now() * 0.007) * 2;
      ctx.ellipse(headTopX, headTopY - 7 + hHover, 8, 3, -0.05, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Draw CROWN (from Campfire Rest quest or if explicitly selected)
    if (p.cosmeticId === 'crown' || restQuestCompleted) {
      ctx.save();
      ctx.fillStyle = 'rgba(251, 191, 36, 0.95)';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1;
      ctx.shadowBlur = 8;
      ctx.shadowColor = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(headTopX - 7, headTopY);
      ctx.lineTo(headTopX - 8, headTopY - 6);
      ctx.lineTo(headTopX - 3, headTopY - 2);
      ctx.lineTo(headTopX, headTopY - 8);
      ctx.lineTo(headTopX + 3, headTopY - 2);
      ctx.lineTo(headTopX + 8, headTopY - 6);
      ctx.lineTo(headTopX + 7, headTopY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // tiny ruby gem
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(headTopX, headTopY - 3, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Draw other individual selected cosmetics if not already covered
    if (p.cosmeticId === 'horns') {
      ctx.save();
      ctx.fillStyle = 'rgba(239, 68, 68, 0.95)';
      ctx.shadowBlur = 8;
      ctx.shadowColor = '#ef4444';
      // left horn
      ctx.beginPath();
      ctx.moveTo(headTopX - 4, headTopY);
      ctx.quadraticCurveTo(headTopX - 9, headTopY - 3, headTopX - 9, headTopY - 8);
      ctx.quadraticCurveTo(headTopX - 6, headTopY - 4, headTopX - 1, headTopY);
      ctx.closePath();
      ctx.fill();
      // right horn
      ctx.beginPath();
      ctx.moveTo(headTopX + 4, headTopY);
      ctx.quadraticCurveTo(headTopX + 9, headTopY - 3, headTopX + 9, headTopY - 8);
      ctx.quadraticCurveTo(headTopX + 6, headTopY - 4, headTopX + 1, headTopY);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (p.cosmeticId === 'leaf') {
      ctx.save();
      ctx.fillStyle = 'rgba(74, 222, 128, 0.95)';
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 1.2;
      ctx.shadowBlur = 6;
      ctx.shadowColor = '#4ade80';
      // stem
      ctx.beginPath();
      ctx.moveTo(headTopX, headTopY);
      ctx.quadraticCurveTo(headTopX + 2, headTopY - 5, headTopX + 1, headTopY - 8);
      ctx.stroke();
      // left leaf
      ctx.beginPath();
      ctx.ellipse(headTopX - 2, headTopY - 7, 3, 1.5, -Math.PI / 4, 0, Math.PI * 2);
      ctx.fill();
      // right leaf
      ctx.beginPath();
      ctx.ellipse(headTopX + 3, headTopY - 8, 3, 1.5, Math.PI / 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Render paralysis graphics
    const paralysis = isP1 ? paralysisStateRef.current.player1 : paralysisStateRef.current.player2;
    if (paralysis.type) {
      ctx.save();
      ctx.shadowBlur = 15;
      if (paralysis.type === 'grass') {
        // Green grabber vines wrapping
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 3.5;
        ctx.shadowColor = '#22c55e';
        for (let idx = 0; idx < 4; idx++) {
          ctx.beginPath();
          ctx.arc(p.x, p.y - 9, 10 + idx * 2.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (paralysis.type === 'rock') {
        // Rocky shell enclosure
        ctx.fillStyle = 'rgba(120, 113, 108, 0.85)';
        ctx.strokeStyle = '#44403c';
        ctx.lineWidth = 2;
        ctx.shadowColor = '#78716c';
        ctx.beginPath();
        ctx.arc(p.x, p.y - 9, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (paralysis.type === 'frost') {
        // Cyan solid ice block encasing
        ctx.fillStyle = 'rgba(165, 243, 252, 0.65)';
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 2.5;
        ctx.shadowColor = '#06b6d4';
        ctx.beginPath();
        ctx.rect(p.x - 14, p.y - 22, 28, 26);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  };

  const getRegionName = (y: number): { name: string; color: string; prefix: string } => {
    if (y > 600) return { name: 'Volcanic Core depths', color: '#f87171', prefix: '🌋' };
    if (y > 0) return { name: 'Obsidian Caverns', color: '#a8a29e', prefix: '🧗' };
    if (y > -600) return { name: 'Whispering Forest Surface', color: '#4ade80', prefix: '🌲' };
    if (y > -1400) return { name: 'Celestial Sky Isles', color: '#38bdf8', prefix: '☁️' };
    if (y > -2200) return { name: 'Shadow Citadel ruins', color: '#a78bfa', prefix: '🏰' };
    return { name: 'Absolute Summit Void', color: '#f472b6', prefix: '🌌' };
  };

  const drawHUDAndIndicators = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    // 1. DYNAMIC REGION DISPLAY
    const avgY = (p1Ref.current.y + p2Ref.current.y) / 2;
    const region = getRegionName(avgY);
    
    ctx.save();
    // Dark sleek banner background at top left
    ctx.fillStyle = 'rgba(12, 10, 9, 0.82)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(16, 16, 210, 24, 6);
    ctx.fill();
    ctx.stroke();

    // Text
    ctx.fillStyle = region.color;
    ctx.font = "bold 9px 'JetBrains Mono', monospace";
    ctx.textAlign = 'left';
    ctx.fillText(`${region.prefix} REGION: ${region.name.toUpperCase()}`, 24, 31);
    ctx.restore();

    // 2. BOSS COMPASS INDICATOR
    const boss = bossRef.current;
    let bX = boss.x;
    let bY = boss.y;
    let activeName = boss.type;
    let bossActive = boss.type !== 'none';
    
    // If boss is not spawned yet, point to the summit y = -2400 where the final boss waits!
    if (!bossActive) {
      bX = (p1Ref.current.x + p2Ref.current.x) / 2;
      bY = -2400;
      activeName = 'Sovereign Kaelen';
    }

    const currentP = p1Ref.current; // focus point
    const dx = bX - currentP.x;
    const dy = bY - currentP.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    // Only draw the compass pointer if the boss/summit is offscreen
    const offscreen = Math.abs(dy) > height / 2 || Math.abs(dx) > width / 2;
    if (offscreen) {
      ctx.save();
      const centerX = width / 2;
      const centerY = 36; // top-center placement
      
      // Calculate angle pointing towards boss/summit
      const angle = Math.atan2(dy, dx);
      
      // Background bubble
      ctx.fillStyle = 'rgba(12, 10, 9, 0.85)';
      ctx.strokeStyle = bossActive ? '#f43f5e' : 'rgba(255,255,255,0.15)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(centerX - 80, centerY - 13, 160, 24, 12);
      ctx.fill();
      ctx.stroke();

      // Draw red glowing pointer arrow
      ctx.save();
      ctx.translate(centerX - 68, centerY - 1);
      ctx.rotate(angle);
      ctx.fillStyle = bossActive ? '#f43f5e' : '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-4, -5);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-4, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Display text
      ctx.fillStyle = '#fca5a5';
      ctx.font = "bold 8px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      const distMeters = Math.max(0, Math.floor(distance / 10));
      ctx.fillText(
        `${bossActive ? '👿' : '🏰'} ${activeName.toUpperCase()}: ${distMeters}m`,
        centerX + 10,
        centerY + 2
      );
      ctx.restore();
    }
  };

  // Real-time Mini Militia style radar/minimap
  const drawMiniMilitiaMinimap = (ctx: CanvasRenderingContext2D, width: number, height: number, seed: number) => {
    const mw = 95;
    const mh = 65;
    const mx = width - mw - 16;
    const my = 42; // slightly below top HUD bar

    // Rounded background with subtle amber futuristic glow
    ctx.save();
    ctx.fillStyle = 'rgba(12, 10, 9, 0.78)';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.3)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(mx, my, mw, mh, 8);
    ctx.fill();
    ctx.stroke();

    const p1 = p1Ref.current;
    const p2 = p2Ref.current;
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;

    // Scale mapping coordinates: represent 1000px horizontally & 650px vertically
    const scaleX = mw / 1000;
    const scaleY = mh / 650;

    const worldToMinimap = (wx: number, wy: number) => {
      const dx = wx - midX;
      const dy = wy - midY;
      return {
        x: mx + mw / 2 + dx * scaleX,
        y: my + mh / 2 + dy * scaleY,
      };
    };

    // Scan nearby procedural solid blocks
    const centerCX = Math.floor(midX / (16 * BLOCK_SIZE));
    const centerCY = Math.floor(midY / (16 * BLOCK_SIZE));

    ctx.fillStyle = 'rgba(120, 113, 108, 0.45)'; // Stone walls
    for (let cx = centerCX - 1; cx <= centerCX + 1; cx++) {
      for (let cy = centerCY - 1; cy <= centerCY + 1; cy++) {
        const chunk = getChunkCached(cx, cy, seed);
        const startX = cx * 16 * BLOCK_SIZE;
        const startY = cy * 16 * BLOCK_SIZE;

        // Step by 2 blocks for raw loop high efficiency
        for (let y = 0; y < 16; y += 2) {
          for (let x = 0; x < 16; x += 2) {
            const block = chunk?.blocks?.[y]?.[x];
            if (block && (block.type === 'solid' || block.type === 'ice' || block.type === 'gate')) {
              const bx = startX + x * BLOCK_SIZE;
              const by = startY + y * BLOCK_SIZE;
              const mpt = worldToMinimap(bx, by);

              // Clip draw points strictly inside the map boundary
              if (mpt.x > mx + 1 && mpt.x < mx + mw - 1 && mpt.y > my + 1 && mpt.y < my + mh - 1) {
                ctx.fillRect(mpt.x, mpt.y, 2.5, 2.5);
              }
            }
          }
        }
      }
    }

    // Draw active interactives as tiny colored pin-points
    for (let cx = centerCX - 1; cx <= centerCX + 1; cx++) {
      for (let cy = centerCY - 1; cy <= centerCY + 1; cy++) {
        const chunk = getChunkCached(cx, cy, seed);
        const startX = cx * 16 * BLOCK_SIZE;
        const startY = cy * 16 * BLOCK_SIZE;

        for (let y = 0; y < 16; y += 3) {
          for (let x = 0; x < 16; x += 3) {
            const block = chunk?.blocks?.[y]?.[x];
            if (block && (block.type === 'campfire' || block.type === 'shrine' || block.type === 'lore' || block.type === 'grapple')) {
              const bx = startX + x * BLOCK_SIZE + 8;
              const by = startY + y * BLOCK_SIZE + 8;
              const mpt = worldToMinimap(bx, by);

              if (mpt.x > mx + 2 && mpt.x < mx + mw - 2 && mpt.y > my + 2 && mpt.y < my + mh - 2) {
                if (block.type === 'campfire') {
                  ctx.fillStyle = '#f97316'; // orange campfire
                } else if (block.type === 'shrine') {
                  ctx.fillStyle = '#38bdf8'; // blue shrine
                } else if (block.type === 'lore') {
                  ctx.fillStyle = '#c084fc'; // purple glyph
                } else {
                  ctx.fillStyle = '#a855f7'; // purple grapple
                }
                ctx.fillRect(mpt.x - 1, mpt.y - 1, 2, 2);
              }
            }
          }
        }
      }
    }

    // Draw magical chain connect line
    const mP1 = worldToMinimap(p1.x, p1.y - 9);
    const mP2 = worldToMinimap(p2.x, p2.y - 9);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(mP1.x, mP1.y);
    ctx.lineTo(mP2.x, mP2.y);
    ctx.stroke();

    // Draw players dots
    const isSingle = isSinglePlayerModeRef.current;
    const activeId = activePlayerIdRef.current;

    const drawPlayerDot = (pt: { x: number; y: number }, color: string, active: boolean) => {
      if (pt.x > mx + 2 && pt.x < mx + mw - 2 && pt.y > my + 2 && pt.y < my + mh - 2) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, active ? 2.5 : 1.8, 0, Math.PI * 2);
        ctx.fill();

        if (active) {
          ctx.strokeStyle = color;
          ctx.lineWidth = 0.5;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 4 + Math.sin(Date.now() * 0.01) * 1.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    };

    drawPlayerDot(mP1, '#fbbf24', !isSingle || activeId === 'player1');
    drawPlayerDot(mP2, '#22d3ee', !isSingle || activeId === 'player2');

    // Title label
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.font = '7px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('OUTPOST RADAR', mx + mw / 2, my + 8);

    ctx.restore();
  };

  // Ambient Weather Generators
  const spawnAmbientWeather = (camX: number, camY: number, biome: BiomeType, w: number, h: number) => {
    if (particlesRef.current.length > 100) return;

    if (biome === 'forest' && Math.random() < 0.08) {
      // falling green leaves
      const rx = camX + (Math.random() * w - w / 2);
      const ry = camY - h / 2 - 20;
      spawnParticle(rx, ry, -1 + Math.random() * 2, 1 + Math.random() * 1.5, '#22c55e', 4, 180, 'leaf');
    } else if (biome === 'ice' && Math.random() < 0.15) {
      // gentle white snowflakes
      const rx = camX + (Math.random() * w - w / 2);
      const ry = camY - h / 2 - 20;
      spawnParticle(rx, ry, -0.5 + Math.random() * 1, 0.8 + Math.random() * 1, '#ffffff', 3, 150, 'snow');
    } else if (biome === 'volcano' && Math.random() < 0.12) {
      // floating volcanic ashes
      const rx = camX + (Math.random() * w - w / 2);
      const ry = camY + h / 2 + 10;
      spawnParticle(rx, ry, -0.5 + Math.random() * 1, -0.6 - Math.random() * 0.8, '#f97316', 3.5, 120, 'ash');
    }
  };

  // Particle System updates
  const spawnParticle = (
    x: number,
    y: number,
    vx: number,
    vy: number,
    color: string,
    size: number,
    maxLife: number,
    type: Particle['type']
  ) => {
    particlesRef.current.push({ x, y, vx, vy, color, size, life: maxLife, maxLife, type });
  };

  const updateAndDrawParticles = (ctx: CanvasRenderingContext2D) => {
    const list = particlesRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life--;
      if (p.life <= 0) {
        list.splice(i, 1);
        continue;
      }

      // Physics updates
      p.x += p.vx;
      p.y += p.vy;

      if (p.type === 'leaf') {
        p.vx += Math.sin(Date.now() * 0.01) * 0.05; // swaying
      }

      const alpha = p.life / p.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;

      if (p.type === 'sparkle') {
        // Draw little diamonds
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - p.size);
        ctx.lineTo(p.x + p.size, p.y);
        ctx.lineTo(p.x, p.y + p.size);
        ctx.lineTo(p.x - p.size, p.y);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  };

  // Helpers: Styling / visual configurations
  const getBiomeSolidColor = (biome: BiomeType): string => {
    switch (biome) {
      case 'forest': return '#14532d'; // Dark forest stone
      case 'ice': return '#1e293b'; // Glacial frozen basalt
      case 'volcano': return '#3c1a1a'; // Crushed magma rock
      case 'crystal': return '#2e1065'; // Amethyst stone
      case 'ruins': return '#374151'; // Slate bricks
      case 'desert': return '#451a03'; // Ochre sandstone
      case 'floating_islands': return '#0f172a'; // Deep abyss slate
      default: return '#292524';
    }
  };

  const getElementColor = (el: ElementType): string => {
    switch (el) {
      case 'fire': return '#ef4444';
      case 'water': return '#3b82f6';
      case 'wind': return '#60a5fa';
      case 'ice': return '#22d3ee';
      case 'electricity': return '#f59e0b';
      case 'nature': return '#22c55e';
      default: return 'rgba(255, 255, 255, 0.4)';
    }
  };

  return (
    <div id="game_canvas_wrapper" ref={containerRef} className="relative flex-1 w-full h-full min-h-0 select-none bg-stone-950 overflow-hidden">
      <canvas id="coop_canvas" ref={canvasRef} className="absolute inset-0 block w-full h-full touch-none" />

      {/* Floating Prompt Notification Panel */}
      {activePrompt && (
        <div id="action_prompt" className="absolute bottom-20 left-1/2 transform -translate-x-1/2 bg-stone-900/90 border border-amber-500/40 text-amber-300 font-sans text-sm py-2 px-4 rounded-full shadow-lg shadow-amber-950/20 flex items-center gap-2 animate-bounce">
          <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
          <span>{activePrompt}</span>
        </div>
      )}

      {/* Dynamic Camera Zoom Selection Panel */}
      <div id="camera_zoom_panel" className="absolute top-4 left-4 bg-stone-900/80 backdrop-blur-md border border-stone-800 rounded-xl p-3 flex flex-col gap-2 pointer-events-auto shadow-2xl">
        <div className="flex items-center gap-2 text-stone-400 font-sans text-xs uppercase tracking-wider font-semibold">
          <Eye className="w-3.5 h-3.5 text-amber-500 animate-pulse" />
          <span>Camera Zoom</span>
        </div>
        <div className="flex gap-1">
          {[
            { label: 'Huge Map', val: 0.38 },
            { label: 'Standard', val: 0.48 },
            { label: 'Focus', val: 0.65 },
          ].map((z) => (
            <button
              id={`btn_zoom_${z.label.toLowerCase()}`}
              key={z.label}
              onClick={() => setZoom(z.val)}
              className={`px-3 py-1 text-xs font-sans font-medium rounded-lg transition-all cursor-pointer ${
                zoom === z.val
                  ? 'bg-amber-500 text-stone-950 font-bold shadow'
                  : 'text-stone-300 hover:bg-stone-800/80'
              }`}
            >
              {z.label}
            </button>
          ))}
        </div>
      </div>

      {/* Touch Joystick & Buttons HUD Layer for Mobile Emulation */}
      <div className="absolute bottom-4 left-0 right-0 pointer-events-none md:hidden flex justify-center p-4 select-none touch-none">
        <div className="flex justify-center items-end pointer-events-auto touch-none">
          {/* Unified Controller Deck Cockpit */}
          <div className="bg-stone-950/90 border border-stone-800 p-3 rounded-[2.5rem] flex items-center gap-4 shadow-2xl backdrop-blur-md">
            
            {/* Joystick container column */}
            <div className="flex flex-col items-center gap-1">
              <span className="text-[8px] text-stone-500 font-mono font-bold tracking-widest uppercase">MOVE</span>
              <div
                id="v_joystick_container"
                className="w-20 h-20 rounded-full bg-stone-900 border border-stone-800 flex items-center justify-center pointer-events-auto relative cursor-grab select-none touch-none shadow-inner"
                onTouchStart={(e) => {
                  e.preventDefault();
                  const bounds = e.currentTarget.getBoundingClientRect();
                  const touchList = e.changedTouches || e.targetTouches;
                  if (touchList.length === 0) return;
                  const touchId = touchList[0].identifier;
                  
                  const handleTouch = (evt: TouchEvent) => {
                    evt.preventDefault();
                    let activeTouch: Touch | null = null;
                    for (let i = 0; i < evt.touches.length; i++) {
                      if (evt.touches[i].identifier === touchId) {
                        activeTouch = evt.touches[i];
                        break;
                      }
                    }
                    if (!activeTouch) return;
                    
                    const dx = activeTouch.clientX - (bounds.left + bounds.width / 2);
                    const dy = activeTouch.clientY - (bounds.top + bounds.height / 2);
                    const maxDist = bounds.width / 2;
                    
                    let normX = dx / maxDist;
                    let normY = dy / maxDist;
                    const normDist = Math.sqrt(normX * normX + normY * normY);
                    if (normDist > 1) {
                      normX /= normDist;
                      normY /= normDist;
                    }
                    
                    touchJoystickRef.current = { x: normX, y: normY };
                    const knob = document.getElementById('v_joystick_knob');
                    if (knob) {
                      knob.style.transform = `translate(${normX * 24}px, ${normY * 24}px)`;
                    }
                  };
                  
                  const handleTouchEnd = (evt: TouchEvent) => {
                    let stillActive = false;
                    for (let i = 0; i < evt.touches.length; i++) {
                      if (evt.touches[i].identifier === touchId) {
                        stillActive = true;
                        break;
                      }
                    }
                    if (!stillActive) {
                      touchJoystickRef.current = { x: 0, y: 0 };
                      const knob = document.getElementById('v_joystick_knob');
                      if (knob) {
                        knob.style.transform = 'translate(0px, 0px)';
                      }
                      window.removeEventListener('touchmove', handleTouch);
                      window.removeEventListener('touchend', handleTouchEnd);
                      window.removeEventListener('touchcancel', handleTouchEnd);
                    }
                  };
                  
                  window.addEventListener('touchmove', handleTouch, { passive: false });
                  window.addEventListener('touchend', handleTouchEnd, { passive: false });
                  window.addEventListener('touchcancel', handleTouchEnd, { passive: false });
                  
                  // Run once for the initial touch coordinate
                  let initialTouch: Touch | null = null;
                  for (let i = 0; i < e.touches.length; i++) {
                    if (e.touches[i].identifier === touchId) {
                      initialTouch = e.touches[i];
                      break;
                    }
                  }
                  if (initialTouch) {
                    const dx = initialTouch.clientX - (bounds.left + bounds.width / 2);
                    const dy = initialTouch.clientY - (bounds.top + bounds.height / 2);
                    const maxDist = bounds.width / 2;
                    let normX = dx / maxDist;
                    let normY = dy / maxDist;
                    const normDist = Math.sqrt(normX * normX + normY * normY);
                    if (normDist > 1) {
                      normX /= normDist;
                      normY /= normDist;
                    }
                    touchJoystickRef.current = { x: normX, y: normY };
                    const knob = document.getElementById('v_joystick_knob');
                    if (knob) {
                      knob.style.transform = `translate(${normX * 24}px, ${normY * 24}px)`;
                    }
                  }
                }}
              >
                <div
                  id="v_joystick_knob"
                  className="w-8 h-8 rounded-full bg-amber-500 border border-amber-400 absolute transition-transform duration-75 shadow-lg flex items-center justify-center text-[10px] text-amber-950 font-black pointer-events-none select-none touch-none"
                >
                  ✙
                </div>
              </div>
            </div>
            
            {/* Tactile Divider column */}
            <div className="h-14 w-[1px] bg-stone-850" />
            
            {/* Action Buttons: JUMP, RUN, FIRE, SWAP */}
            <div className="flex gap-2 items-center pointer-events-auto touch-none select-none">
              
              {/* SWAP button */}
              <div className="flex flex-col items-center gap-1">
                <span className="text-[7px] text-stone-500 font-mono font-bold tracking-widest uppercase">SWAP</span>
                <button
                  id="btn_swap"
                  className="w-11 h-11 rounded-full bg-indigo-600/60 active:bg-indigo-500 border border-indigo-400/30 text-white font-sans text-[9px] font-black shadow-lg flex flex-col items-center justify-center select-none cursor-pointer transition transform active:scale-90 touch-none"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    const nextPlayer = activePlayerId === 'player1' ? 'player2' : 'player1';
                    if (onSetActivePlayerId) onSetActivePlayerId(nextPlayer);
                  }}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    const nextPlayer = activePlayerId === 'player1' ? 'player2' : 'player1';
                    if (onSetActivePlayerId) onSetActivePlayerId(nextPlayer);
                  }}
                >
                  <span className="text-[11px] leading-none">⇋</span>
                </button>
              </div>

              {/* RUN button */}
              <div className="flex flex-col items-center gap-1">
                <span className="text-[7px] text-stone-500 font-mono font-bold tracking-widest uppercase">RUN</span>
                <button
                  id="btn_run"
                  className="w-11 h-11 rounded-full bg-emerald-600/60 active:bg-emerald-500 border border-emerald-400/30 text-white font-sans text-xs font-black shadow-lg flex items-center justify-center select-none cursor-pointer transition transform active:scale-90 touch-none"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    touchButtonsRef.current.run = true;
                  }}
                  onPointerUp={(e) => {
                    e.preventDefault();
                    touchButtonsRef.current.run = false;
                  }}
                  onPointerLeave={(e) => {
                    e.preventDefault();
                    touchButtonsRef.current.run = false;
                  }}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    touchButtonsRef.current.run = true;
                  }}
                  onTouchEnd={(e) => {
                    e.preventDefault();
                    touchButtonsRef.current.run = false;
                  }}
                >
                  <span className="text-[10px]">⏩</span>
                </button>
              </div>

              {/* JUMP button */}
              <div className="flex flex-col items-center gap-1">
                <span className="text-[7px] text-stone-500 font-mono font-bold tracking-widest uppercase">JUMP</span>
                <button
                  id="btn_jump"
                  className="w-11 h-11 rounded-full bg-amber-600/60 active:bg-amber-500 border border-amber-400/45 text-white font-sans text-xs font-black shadow-lg flex items-center justify-center select-none cursor-pointer transition transform active:scale-90 touch-none"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    touchButtonsRef.current.jump = true;
                  }}
                  onPointerUp={(e) => {
                    e.preventDefault();
                    touchButtonsRef.current.jump = false;
                  }}
                  onPointerLeave={(e) => {
                    e.preventDefault();
                    touchButtonsRef.current.jump = false;
                  }}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    touchButtonsRef.current.jump = true;
                  }}
                  onTouchEnd={(e) => {
                    e.preventDefault();
                    touchButtonsRef.current.jump = false;
                  }}
                >
                  <span className="text-[10px]">⬆️</span>
                </button>
              </div>

              {/* FIRE button */}
              <div className="flex flex-col items-center gap-1">
                <span className="text-[7px] text-stone-500 font-mono font-bold tracking-widest uppercase">FIRE</span>
                <button
                  id="btn_fire"
                  className="w-12 h-12 rounded-full bg-red-600/60 active:bg-red-500 border border-red-400/30 text-white font-sans text-[11px] font-black shadow-lg flex items-center justify-center select-none cursor-pointer transition transform active:scale-90 touch-none"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    const actId = activePlayerIdRef.current;
                    fireProjectile(actId);
                  }}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    const actId = activePlayerIdRef.current;
                    fireProjectile(actId);
                  }}
                >
                  <span>🔥</span>
                </button>
              </div>

            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
