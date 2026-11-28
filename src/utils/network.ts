/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { NetworkMessage, RoomState, PlayerState, ElementType, Vector2D } from '../types.js';

export type NetworkCallback = (msg: NetworkMessage) => void;

export class GameNetworkManager {
  private ws: WebSocket | null = null;
  private roomCode = '';
  private playerName = '';
  private seed: number | undefined;
  private listeners: Set<NetworkCallback> = new Set();
  private reconnectTimeout: number | null = null;
  private isIntentionalDisconnect = false;
  private retryCount = 0;
  
  public playerId: 'player1' | 'player2' | null = null;
  public roomState: RoomState | null = null;
  public connectionStatus: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' = 'disconnected';

  constructor() {
    // Shared singleton behavior or instantiable manager
  }

  public addListener(cb: NetworkCallback) {
    this.listeners.add(cb);
  }

  public removeListener(cb: NetworkCallback) {
    this.listeners.delete(cb);
  }

  private triggerListeners(msg: NetworkMessage) {
    for (const cb of this.listeners) {
      try {
        cb(msg);
      } catch (err) {
        console.error('Error in network message listener:', err);
      }
    }
  }

  public connect(roomCode: string, playerName: string, seed?: number, cosmeticId: string = 'none') {
    this.roomCode = roomCode.trim().toUpperCase();
    this.playerName = playerName.trim();
    this.seed = seed;
    this.isIntentionalDisconnect = false;
    this.connectionStatus = this.retryCount > 0 ? 'reconnecting' : 'connecting';

    if (this.ws) {
      try {
        this.ws.close();
      } catch (e) {}
    }

    // Determine absolute dynamic WebSocket URL
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    const wsUrl = `${protocol}//${host}/ws`;

    console.log(`Connecting to WebSocket server at ${wsUrl}...`);

    try {
      this.ws = new WebSocket(wsUrl);
    } catch (err) {
      console.error('Failed to create WebSocket instance:', err);
      this.handleDisconnect();
      return;
    }

    this.ws.onopen = () => {
      console.log('WebSocket connection established!');
      this.connectionStatus = 'connected';
      this.retryCount = 0;

      // Join the specified room immediately upon connection
      this.send({
        type: 'join-room',
        payload: {
          roomCode: this.roomCode,
          playerName: this.playerName,
          seed: this.seed,
          cosmeticId: cosmeticId,
        },
      } as any);
    };

    this.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as NetworkMessage;

        // Internal interceptor to keep local state caches synced
        if (msg.type === 'welcome') {
          this.playerId = msg.payload.playerId as 'player1' | 'player2';
          this.roomState = msg.payload.roomState;
          this.roomCode = this.roomState.roomCode;
          console.log(`Successfully welcomed as ${this.playerId} in room ${this.roomCode}`);
        } else if (msg.type === 'sync-state') {
          this.roomState = msg.payload;
        } else if (msg.type === 'player-joined') {
          this.roomState = msg.payload.roomState;
          console.log(`Player joined: ${msg.payload.player.name}`);
        } else if (msg.type === 'save-confirmed') {
          this.roomState = msg.payload.roomState;
          console.log(`Save completed at custom coordinates:`, this.roomState.lastSaveX, this.roomState.lastSaveY);
        } else if (msg.type === 'unlock-ability') {
          if (this.roomState && !this.roomState.unlockedAbilities.includes(msg.payload.ability)) {
            this.roomState.unlockedAbilities.push(msg.payload.ability);
          }
        } else if (msg.type === 'set-element') {
          if (this.roomState) {
            this.roomState.activeElement = msg.payload.element;
          }
        } else if (msg.type === 'interact-world') {
          if (this.roomState) {
            this.roomState.worldInteractions[msg.payload.key] = msg.payload.val;
          }
        } else if (msg.type === 'discover-lore') {
          if (this.roomState && !this.roomState.discoveredLore.includes(msg.payload.loreId)) {
            this.roomState.discoveredLore.push(msg.payload.loreId);
          }
        }

        // Trigger listener callbacks
        this.triggerListeners(msg);
      } catch (err) {
        console.error('Error parsing WebSocket packet data:', err);
      }
    };

    this.ws.onclose = () => {
      console.warn('WebSocket connection closed.');
      this.handleDisconnect();
    };

    this.ws.onerror = (err) => {
      console.error('WebSocket error encountered:', err);
      // Let onclose handle the recovery
    };
  }

  private handleDisconnect() {
    this.connectionStatus = 'disconnected';
    if (this.isIntentionalDisconnect) return;

    // Retry auto-reconnection using backoff parameters
    this.retryCount++;
    const delay = Math.min(1000 * this.retryCount, 10000); // Back off up to 10 seconds
    console.log(`Reconnecting to room ${this.roomCode} in ${delay}ms (attempt #${this.retryCount})...`);

    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
    }

    this.reconnectTimeout = window.setTimeout(() => {
      this.connect(this.roomCode, this.playerName, this.seed);
    }, delay);
  }

  public disconnect() {
    this.isIntentionalDisconnect = true;
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch (e) {}
      this.ws = null;
    }
    this.playerId = null;
    this.roomState = null;
    this.connectionStatus = 'disconnected';
    this.retryCount = 0;
  }

  public send(msg: NetworkMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else {
      console.warn('Cannot send packet, WebSocket is not open.');
    }
  }

  // Position sync broadcast shortcut
  public syncPosition(
    x: number,
    y: number,
    vx: number,
    vy: number,
    isGrounded: boolean,
    facingLeft: boolean,
    grapplingTo: Vector2D | null,
    isSaving: boolean,
    cosmeticId: string
  ) {
    if (!this.playerId) return;
    this.send({
      type: 'update-player',
      payload: {
        id: this.playerId,
        x,
        y,
        vx,
        vy,
        isGrounded,
        facingLeft,
        grapplingTo,
        isSaving,
        cosmeticId,
      },
    });
  }
}
export const networkManager = new GameNetworkManager();
