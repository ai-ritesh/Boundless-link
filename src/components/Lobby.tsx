/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { COSMETICS } from '../types.js';
import { Play, User, Users, Compass, HelpCircle, ArrowRight, Layers } from 'lucide-react';

interface LobbyProps {
  onJoinRoom: (roomCode: string, name: string, isSandbox: boolean, isSinglePlayer: boolean, cosmeticId: string) => void;
  isLoading: boolean;
}

export default function Lobby({ onJoinRoom, isLoading }: LobbyProps) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [selectedCosmetic, setSelectedCosmetic] = useState('none');
  const [activeTab, setActiveTab] = useState<'join' | 'guide'>('join');

  const handleCreateNewRoom = () => {
    onJoinRoom('', name || 'Wanderer', false, false, selectedCosmetic);
  };

  const handleJoinWithCode = () => {
    if (!code.trim()) return;
    onJoinRoom(code, name || 'Wanderer', false, false, selectedCosmetic);
  };

  const handleJoinSandbox = () => {
    onJoinRoom('SANDBOX', name || 'Solo Explorer', true, false, selectedCosmetic);
  };

  const handleJoinSinglePlayer = () => {
    onJoinRoom('SOLO_SOUL', name || 'Spirit Ranger', false, true, selectedCosmetic);
  };

  return (
    <div id="game_lobby" className="w-full h-full bg-stone-950 flex flex-col justify-between p-6 font-sans select-none overflow-y-auto">
      {/* Title Header */}
      <div className="text-center mt-4">
        <h1 className="text-2xl font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-amber-400 via-orange-400 to-cyan-400 uppercase">
          TETHER BOUND
        </h1>
        <p className="text-[10px] tracking-widest text-stone-500 uppercase mt-1 font-mono">
          2D Co-op Physics Adventure
        </p>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-stone-900 mt-2">
        <button
          onClick={() => setActiveTab('join')}
          className={`flex-1 py-2 text-center text-xs uppercase tracking-wider font-semibold border-b-2 transition ${
            activeTab === 'join' ? 'border-amber-500 text-amber-400' : 'border-transparent text-stone-500'
          }`}
        >
          Lobby
        </button>
        <button
          onClick={() => setActiveTab('guide')}
          className={`flex-1 py-2 text-center text-xs uppercase tracking-wider font-semibold border-b-2 transition ${
            activeTab === 'guide' ? 'border-amber-500 text-amber-400' : 'border-transparent text-stone-500'
          }`}
        >
          How To Play
        </button>
      </div>

      {activeTab === 'join' ? (
        <div className="flex-1 flex flex-col gap-5 justify-center py-4">
          {/* Player Name Input */}
          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] text-stone-400 uppercase tracking-widest pl-1 font-semibold flex items-center gap-1.5">
              <User className="w-3 h-3 text-stone-500" />
              <span>Adventurer Name</span>
            </label>
            <input
              type="text"
              id="lobby_input_name"
              placeholder="Enter your name..."
              maxLength={12}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-stone-900 border border-stone-800 rounded-lg py-2.5 px-3 text-sm text-stone-200 focus:outline-none focus:border-amber-500/50 transition font-mono"
            />
          </div>

          {/* Cosmetic Selection */}
          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] text-stone-400 uppercase tracking-widest pl-1 font-semibold flex items-center gap-1.5">
              <Layers className="w-3 h-3 text-stone-500" />
              <span>Select Spirit Aura</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {COSMETICS.map((cos) => {
                const isSelected = selectedCosmetic === cos.id;
                return (
                  <button
                    key={cos.id}
                    id={`cosmetic_${cos.id}`}
                    onClick={() => setSelectedCosmetic(cos.id)}
                    className={`p-2 rounded-lg border text-[10px] font-semibold flex flex-col items-center gap-1.5 transition ${
                      isSelected
                        ? 'bg-amber-950/20 border-amber-500/80 text-amber-300'
                        : 'bg-stone-900/40 border-stone-800/80 text-stone-400 hover:bg-stone-900'
                    }`}
                  >
                    <span className="w-3.5 h-3.5 rounded-full border border-white/20" style={{ backgroundColor: cos.color }} />
                    <span className="truncate w-full text-center">{cos.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Room Pairing Inputs */}
          <div className="flex flex-col gap-2.5 mt-1">
            {/* 1 Player Companion Mode Action Button */}
            <button
              id="btn_singleplayer"
              onClick={handleJoinSinglePlayer}
              disabled={isLoading}
              className="h-12 rounded-xl bg-gradient-to-r from-amber-500/80 to-cyan-500/80 active:from-amber-600 active:to-cyan-600 text-stone-950 text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2.5 shadow-lg shadow-amber-500/10 hover:shadow-cyan-500/10 border border-white/20 transition cursor-pointer"
            >
              <User className="w-4.5 h-4.5 stroke-[2.5px]" />
              <span>1 Player (Companion Mode)</span>
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              {/* Create Room Button */}
              <button
                id="btn_create_room"
                onClick={handleCreateNewRoom}
                disabled={isLoading}
                className="h-10 rounded-lg bg-stone-900 active:bg-stone-800 border border-stone-800 hover:border-amber-500/30 text-[11px] font-bold text-amber-400 uppercase tracking-wider flex items-center justify-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5 text-amber-500" />
                <span>Host Game</span>
              </button>

              {/* Solo Sandbox Button */}
              <button
                id="btn_sandbox"
                onClick={handleJoinSandbox}
                disabled={isLoading}
                className="h-10 rounded-lg bg-stone-900 active:bg-stone-800 border border-stone-800 hover:border-cyan-500/30 text-[11px] font-bold text-cyan-400 uppercase tracking-wider flex items-center justify-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 text-cyan-400" />
                <span>Local Sandbox</span>
              </button>
            </div>
          </div>

          {/* Join with Invite Code Form */}
          <div className="flex flex-col gap-1.5 border-t border-stone-900/50 pt-4">
            <label className="text-[10px] text-stone-500 uppercase tracking-widest pl-1 font-semibold flex items-center gap-1.5">
              <span>Have a friend's room code?</span>
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                id="lobby_input_code"
                placeholder="4-LETTER CODE"
                maxLength={4}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="flex-1 bg-stone-900 border border-stone-800 rounded-lg py-2.5 px-3 text-sm text-stone-200 focus:outline-none focus:border-amber-500/50 text-center tracking-widest font-bold uppercase font-mono"
              />
              <button
                id="btn_join_room"
                onClick={handleJoinWithCode}
                disabled={isLoading || !code.trim()}
                className="px-5 rounded-lg bg-amber-500 active:bg-amber-600 disabled:opacity-50 text-stone-950 text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <span>JOIN</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col gap-4 overflow-y-auto py-4 font-mono text-xs text-stone-400 leading-relaxed max-h-[50vh]">
          <div className="flex flex-col gap-2 bg-stone-900/30 border border-stone-900 p-3 rounded-lg">
            <span className="text-amber-400 font-bold uppercase tracking-wider flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5" />
              <span>Physics Tether</span>
            </span>
            <span>You and your partner are permanently connected by a magical elastic cord. When stretched, the cord applies pulling forces to both of you. Jump off cliffs to swing like pendulums!</span>
          </div>

          <div className="flex flex-col gap-2 bg-stone-900/30 border border-stone-900 p-3 rounded-lg">
            <span className="text-purple-400 font-bold uppercase tracking-wider flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" />
              <span>Seeded Exploration</span>
            </span>
            <span>The world generates infinitely and deterministically based on your room seed. Climb up to explore Floating Sky Islands or dig down to find Deep Caverns.</span>
          </div>

          <div className="flex flex-col gap-2 bg-stone-900/30 border border-stone-900 p-3 rounded-lg">
            <span className="text-cyan-400 font-bold uppercase tracking-wider flex items-center gap-1.5">
              <Play className="w-3.5 h-3.5" />
              <span>Keyboard Controls</span>
            </span>
            <div className="flex flex-col gap-2.5 text-[11px]">
              <div>
                <strong className="text-amber-400 font-bold">1 Player (Companion Mode):</strong>
                <div className="text-[10px] pl-2 text-stone-300">
                  • Control active soul: <span className="text-amber-400">WASD / Space (Jump)</span><br />
                  • Grapple Anchor hook: <span className="text-amber-400">E / L</span><br />
                  • Swap active soul (Sol ⇋ Luna): <span className="text-amber-400 font-bold">TAB / Q</span><br />
                  • Companion AI State (Follow ⇋ Anchor): <span className="text-cyan-400 font-bold">C</span>
                </div>
              </div>
              <div className="border-t border-stone-900 pt-2">
                <strong className="text-purple-400 font-bold">Local Sandbox / Co-op:</strong>
                <div className="text-[10px] pl-2 text-stone-300">
                  • Player 1 (Sol): <span className="text-amber-400">WASD</span>, Jump with <span className="text-amber-400">Space / K</span>, Cable with <span className="text-amber-400">E / L</span><br />
                  • Player 2 (Luna): <span className="text-cyan-400">Arrows</span>, Jump with <span className="text-cyan-400">Enter / Z</span>, Cable with <span className="text-cyan-400">Shift / X</span>
                </div>
              </div>
              <div className="border-t border-stone-900 pt-2">
                <strong className="text-blue-400 font-bold">🚀 Mini Militia Jetpack Flight:</strong>
                <div className="text-[10px] pl-2 text-stone-300">
                  Hold <span className="text-blue-400">JUMP / SPACE</span> in mid-air to engage gravity-defying rocket thrusters! Recharges on ground.
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 bg-stone-900/30 border border-stone-900 p-3 rounded-lg">
            <span className="text-emerald-400 font-bold uppercase tracking-wider flex items-center gap-1.5">
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Save & Continue</span>
            </span>
            <span>Progress can only be saved at Campfires. Both players must stand together and press sit concurrently. Next session, join the same Room Code to resume from that spot!</span>
          </div>
        </div>
      )}

      {/* Footer Info */}
      <div className="text-center py-2 border-t border-stone-900">
        <span className="text-[9px] text-stone-600 font-mono tracking-widest uppercase">
          Android Build Simulated Inside Web-Frame
        </span>
      </div>
    </div>
  );
}
