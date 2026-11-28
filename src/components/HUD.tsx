/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ElementType, RoomState, LORE_ITEMS, Quest } from '../types.js';
import { Sparkles, BookOpen, Disc, Zap, Flame, Droplets, Wind, Wifi, RefreshCw, Anchor, Compass, Trophy, Award, Star, Settings, ChevronDown } from 'lucide-react';

interface HUDProps {
  roomState: RoomState | null;
  playerId: 'player1' | 'player2' | null;
  connectionStatus: string;
  onSelectElement: (el: ElementType) => void;
  discoveredLore: string[]; // List of lore keys found
  onShowInstructions: () => void;
  isSinglePlayerMode?: boolean;
  activePlayerId?: 'player1' | 'player2';
  companionStance?: 'follow' | 'anchor';
  onSwapPlayer?: () => void;
  onToggleCompanionStance?: () => void;
  quests?: Quest[];
}

export default function HUD({
  roomState,
  playerId,
  connectionStatus,
  onSelectElement,
  discoveredLore,
  onShowInstructions,
  isSinglePlayerMode = false,
  activePlayerId = 'player1',
  companionStance = 'follow',
  onSwapPlayer,
  onToggleCompanionStance,
  quests = [],
}: HUDProps) {
  const [showLoreBook, setShowLoreBook] = useState(false);
  const [selectedLoreText, setSelectedLoreText] = useState<{ title: string; text: string } | null>(null);
  const [showQuestsPanel, setShowQuestsPanel] = useState(false); // Collapsed by default to prevent blocking the screen!
  const [showEventDropdown, setShowEventDropdown] = useState(false);

  if (!roomState) return null;

  const currentElement = roomState.activeElement;

  const getElementIcon = (el: ElementType) => {
    switch (el) {
      case 'fire': return <Flame className="w-3.5 h-3.5 text-red-400" />;
      case 'ice': return <Sparkles className="w-3.5 h-3.5 text-cyan-300" />;
      case 'electricity': return <Zap className="w-3.5 h-3.5 text-amber-400" />;
      case 'nature': return <Sparkles className="w-3.5 h-3.5 text-emerald-400" />;
      case 'wind': return <Wind className="w-3.5 h-3.5 text-sky-400" />;
      case 'water': return <Droplets className="w-3.5 h-3.5 text-blue-400" />;
      default: return <Disc className="w-3.5 h-3.5 text-zinc-500" />;
    }
  };

  const triggerWorldEvent = (eventType: string) => {
    window.dispatchEvent(new CustomEvent('trigger-world-event', { detail: { eventType } }));
    setShowEventDropdown(false);
  };

  const events = [
    { id: 'earthquake', name: '🌋 Earthquake' },
    { id: 'meteor_shower', name: '☄️ Meteor Shower' },
    { id: 'eclipse', name: '🌑 Solar Eclipse' },
    { id: 'distortion', name: '🌀 Reality Distortion' },
    { id: 'collapse', name: '🧱 Island Collapse' },
    { id: 'blizzard', name: '❄️ Blizzard Storm' },
    { id: 'eruption', name: '🔥 Lava Eruption' },
    { id: 'toxic_fog', name: '☣️ Toxic Miasma' },
    { id: 'storm', name: '⚡ Giant Tempest' },
  ];

  return (
    <div id="game_hud" className="absolute inset-x-0 top-0 p-2 pointer-events-none flex flex-col gap-2 font-sans select-none z-30">
      {/* Horizontally aligned compact top menu bar */}
      <div className="flex items-center justify-between w-full bg-stone-950/90 border border-stone-800/80 p-1 px-2.5 rounded-lg shadow-lg pointer-events-auto gap-2 backdrop-blur-sm">
        
        {/* Left Section: Connection & Character Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1 px-1.5 py-0.5 bg-stone-900 border border-stone-800 rounded text-[9px] font-mono text-stone-300">
            <span className="text-amber-400 font-bold">{roomState.roomCode}</span>
            <Wifi className={`w-3 h-3 ${connectionStatus.includes('connected') || connectionStatus.includes('SANDBOX') || connectionStatus.includes('SOLO') ? 'text-emerald-400' : 'text-red-400'}`} />
          </div>

          {/* Spirit Soul Link (Single Player buttons) */}
          {isSinglePlayerMode && (
            <div className="flex items-center gap-1 border-l border-stone-800 pl-1.5">
              <button
                onClick={onSwapPlayer}
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase transition cursor-pointer ${
                  activePlayerId === 'player1'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500/20'
                    : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/20'
                }`}
                title="Swap controlled character (Q or TAB)"
              >
                <RefreshCw className="w-2.5 h-2.5 animate-pulse" />
                <span>{activePlayerId === 'player1' ? 'Sol' : 'Luna'}</span>
              </button>

              <button
                onClick={onToggleCompanionStance}
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase transition cursor-pointer ${
                  companionStance === 'follow'
                    ? 'bg-stone-900 border-stone-800 text-stone-400 hover:border-emerald-500/20'
                    : 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300 hover:border-emerald-500/60'
                }`}
                title="Toggle companion AI behavior (C)"
              >
                {companionStance === 'anchor' ? <Anchor className="w-2.5 h-2.5" /> : <Compass className="w-2.5 h-2.5" />}
                <span>{companionStance}</span>
              </button>
            </div>
          )}
        </div>

        {/* Center Section: Compact Title */}
        <div className="flex items-center gap-1 bg-stone-900/60 px-3 py-1 rounded-full border border-stone-800/50 shrink-0">
          <span className="text-[9px] text-amber-500 font-mono tracking-wider font-bold">SACRED TETHER FIELD</span>
        </div>

        {/* Right Section: Action Panels & Dropdown Triggers */}
        <div className="flex items-center gap-1 shrink-0 relative">
          
          {/* World Event Console Simulator Dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowEventDropdown(!showEventDropdown)}
              className="flex items-center gap-1 bg-amber-500/10 border border-amber-500/30 hover:border-amber-500/60 text-amber-300 px-2 py-0.5 rounded text-[9px] font-bold uppercase transition"
              title="Simulator for live environmental disasters and world bosses!"
            >
              <span>⚡ Events</span>
              <ChevronDown className="w-2.5 h-2.5" />
            </button>

            {showEventDropdown && (
              <div className="absolute right-0 mt-1 w-44 bg-stone-950 border border-amber-500/40 rounded-lg shadow-2xl p-1 z-40 flex flex-col gap-0.5">
                <span className="text-[7.5px] font-mono text-amber-500/80 font-bold px-2 py-1 uppercase tracking-wider border-b border-stone-900">
                  Trigger World Event
                </span>
                {events.map((ev) => (
                  <button
                    key={ev.id}
                    onClick={() => triggerWorldEvent(ev.id)}
                    className="text-left w-full px-2 py-1 text-[9px] font-medium text-stone-300 hover:bg-stone-900 rounded transition uppercase"
                  >
                    {ev.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Lore Codex Book */}
          <button
            onClick={() => {
              setShowLoreBook(true);
              if (discoveredLore.length > 0) {
                const firstId = discoveredLore[0];
                if (LORE_ITEMS[firstId]) setSelectedLoreText(LORE_ITEMS[firstId]);
              }
            }}
            className="flex items-center gap-1 py-0.5 px-2 rounded border border-purple-500/20 hover:border-purple-500/50 text-purple-300 text-[9px] font-semibold transition"
          >
            <BookOpen className="w-3 h-3" />
            <span>Glyphs ({discoveredLore.length})</span>
          </button>

          {/* Manual */}
          <button
            onClick={onShowInstructions}
            className="flex items-center justify-center py-0.5 px-2 rounded border border-stone-800 hover:border-stone-600 text-stone-300 text-[9px] font-semibold transition"
          >
            <span>Help</span>
          </button>
        </div>
      </div>



      {/* Lore Scroll Modal Overlay */}
      {showLoreBook && (
        <div id="lore_book_modal" className="fixed inset-0 bg-stone-950/90 flex items-center justify-center p-6 z-50 pointer-events-auto">
          <div className="w-full max-w-md bg-stone-900 border border-stone-800 rounded-xl shadow-2xl flex flex-col max-h-[80vh] overflow-hidden">
            <div className="p-3 border-b border-stone-800 flex justify-between items-center bg-stone-900">
              <h3 className="text-xs font-bold tracking-wider text-stone-200 uppercase flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-purple-400" />
                <span>Ancient Lore Codex</span>
              </h3>
              <button
                onClick={() => {
                  setShowLoreBook(false);
                  setSelectedLoreText(null);
                }}
                className="text-stone-400 hover:text-white text-[10px] font-semibold px-2 py-1 rounded hover:bg-stone-800"
              >
                CLOSE
              </button>
            </div>

            <div className="flex-1 overflow-hidden p-3 flex gap-3 h-[400px]">
              {/* Left Column */}
              <div className="w-1/3 border-r border-stone-800 pr-2 flex flex-col gap-1 overflow-y-auto">
                <span className="text-[9px] text-stone-400 font-bold uppercase tracking-wider mb-1">
                  Glyph Entries
                </span>
                {discoveredLore.map((key) => {
                  const item = LORE_ITEMS[key];
                  if (!item) return null;
                  return (
                    <button
                      key={key}
                      onClick={() => setSelectedLoreText(item)}
                      className="text-left p-1 rounded text-[10px] font-medium text-purple-300 hover:bg-purple-950/20 truncate transition block"
                    >
                      {item.title}
                    </button>
                  );
                })}
                {discoveredLore.length === 0 && (
                  <span className="text-[9px] text-stone-500 italic">No glyphs found yet.</span>
                )}
              </div>

              {/* Right Column */}
              <div className="flex-1 pl-1 overflow-y-auto">
                {selectedLoreText ? (
                  <div className="flex flex-col gap-1.5">
                    <h4 className="text-[11px] font-bold text-amber-400 uppercase tracking-wider">
                      {selectedLoreText.title}
                    </h4>
                    <p className="text-stone-300 text-[10px] leading-relaxed font-mono whitespace-pre-line bg-stone-950 p-2.5 rounded border border-stone-800">
                      {selectedLoreText.text}
                    </p>
                  </div>
                ) : (
                  <div className="h-full flex items-center justify-center text-stone-500 text-[10px] italic text-center">
                    Select a glyph on the left to decrypt.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
