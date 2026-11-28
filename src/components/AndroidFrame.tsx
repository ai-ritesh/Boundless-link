/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { Wifi, Battery, Signal } from 'lucide-react';

interface AndroidFrameProps {
  children: React.ReactNode;
}

export default function AndroidFrame({ children }: AndroidFrameProps) {
  const [time, setTime] = useState('12:00');

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      let hrs = now.getHours();
      let mins: string | number = now.getMinutes();
      const ampm = hrs >= 12 ? 'PM' : 'AM';
      hrs = hrs % 12;
      hrs = hrs ? hrs : 12; // hour 0 is 12
      mins = mins < 10 ? '0' + mins : mins;
      setTime(`${hrs}:${mins} ${ampm}`);
    };
    updateClock();
    const interval = setInterval(updateClock, 60000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div
      id="android_device_wrapper"
      className="relative mx-auto w-full max-w-lg aspect-[9/16] bg-stone-950 rounded-[44px] border-[14px] border-stone-800/95 shadow-2xl shadow-stone-950/80 flex flex-col overflow-hidden ring-1 ring-white/10"
      style={{ maxHeight: '88vh' }}
    >
      {/* 1. Android Status Bar */}
      <div
        id="android_status_bar"
        className="h-10 bg-stone-900/40 border-b border-stone-900/10 flex justify-between items-center px-6 text-[10px] font-sans font-bold text-stone-300 pointer-events-none select-none z-40 relative shrink-0"
      >
        {/* Left Side: Time */}
        <span className="tracking-wide font-medium">{time}</span>

        {/* Center: Punch hole camera notch */}
        <div className="absolute left-1/2 top-1/2 transform -translate-x-1/2 -translate-y-1/2 flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-stone-900 border border-stone-800/40 flex items-center justify-center">
            <div className="w-1 h-1 rounded-full bg-blue-950/40" />
          </div>
          <div className="w-14 h-1.5 rounded-full bg-stone-950/60" /> {/* Speaker notch */}
        </div>

        {/* Right Side: Network Status Icons */}
        <div className="flex items-center gap-2">
          <Signal className="w-3 h-3 text-stone-300" />
          <Wifi className="w-3 h-3 text-stone-300" />
          <div className="flex items-center gap-1">
            <Battery className="w-3.5 h-3.5 text-stone-300" />
            <span className="text-[9px] font-semibold text-stone-400">88%</span>
          </div>
        </div>
      </div>

      {/* 2. Embedded App Screen Context */}
      <div id="android_screen_body" className="flex-1 w-full relative overflow-hidden bg-stone-950">
        {children}
      </div>

      {/* 3. Bottom Android Gestures Home-Pill */}
      <div
        id="android_navigation_rail"
        className="h-6 bg-stone-900/20 flex items-center justify-center pointer-events-none select-none z-40 relative shrink-0"
      >
        <div className="w-28 h-1 rounded-full bg-stone-500/80" />
      </div>
    </div>
  );
}
