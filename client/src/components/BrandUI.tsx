import React from 'react';

export function BrandCrest({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3 group">
      <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gold-400/50 bg-gradient-to-br from-[#231E18] via-[#13151C] to-[#0B0C10] shadow-lg shadow-black/50">
        <svg viewBox="0 0 48 48" className="h-7 w-7" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="torGold" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FAF6EE" />
              <stop offset="45%" stopColor="#E4C36B" />
              <stop offset="100%" stopColor="#D47B42" />
            </linearGradient>
          </defs>
          <path
            d="M14 37V12.5C14 11.7 14.7 11 15.5 11H26C31.5 11 35 14.1 35 19C35 22.8 32.6 25.6 28.8 26.5L35.5 37H29.2L23.2 27.1H19.4V37H14ZM19.4 22.5H25.3C28.1 22.5 29.7 21.1 29.7 19C29.7 16.9 28.1 15.6 25.3 15.6H19.4V22.5Z"
            fill="url(#torGold)"
          />
          <circle cx="35.5" cy="11.5" r="2" fill="url(#torGold)" />
        </svg>
      </div>
      <div className="leading-tight">
        <div className="flex items-baseline gap-1.5">
          <span className="font-display text-lg sm:text-xl font-bold tracking-[0.07em] text-cream-50 group-hover:text-gold-300 transition">
            TASTE OF REBELLION&apos;S
          </span>
          {!compact && (
            <span className="hidden sm:inline font-script text-lg text-copper-400">premium!</span>
          )}
        </div>
        <div className="text-[9px] sm:text-[10px] uppercase tracking-[0.2em] text-cream-300 font-medium">
          Cafe • Floodlit Turf • RC Arena • Events
        </div>
      </div>
    </div>
  );
}

export const INSTAGRAM_URL = 'https://www.instagram.com/rebellionssports/';
export const INSTAGRAM_HANDLE = '@rebellionssports';
