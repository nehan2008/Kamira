import React from 'react';
import { Film } from 'lucide-react';
import { CaptureItem } from '../types/camera';

export type CameraDialMode = 'photo' | 'video' | 'motion_photo';

interface BottomShutterBarProps {
  dialMode: CameraDialMode;
  captureKind: 'photo' | 'video';
  isRecording: boolean;
  captures: CaptureItem[];
  activePanel: 'none' | 'filters' | 'darkroom' | 'optics' | 'presets';
  onSelectDialMode: (mode: CameraDialMode) => void;
  onShutterAction: () => void;
  onOpenGallery: () => void;
  onOpenFilters: () => void;
  onToggleOptics: () => void;
  onToggleDarkroom: () => void;
  onTogglePresets: () => void;
}

const DIAL_MODES: { id: CameraDialMode; label: string }[] = [
  { id: 'photo', label: 'PHOTO' },
  { id: 'video', label: 'VIDEO' },
  { id: 'motion_photo', label: 'MOTION PHOTO' },
];

export const BottomShutterBar: React.FC<BottomShutterBarProps> = ({
  dialMode,
  captureKind,
  isRecording,
  captures,
  activePanel,
  onSelectDialMode,
  onShutterAction,
  onOpenGallery,
  onOpenFilters,
  onToggleOptics,
  onToggleDarkroom,
  onTogglePresets,
}) => {
  const isRedShutter = captureKind === 'video';
  const isMotionShutter = dialMode === 'motion_photo';

  return (
    <footer
      aria-label="Camera Shutter and Mode Controls"
      className="shrink-0 bg-black px-4 sm:px-6 pt-1.5 pb-[max(0.85rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-2.5 select-none"
    >
      {/* Minimal 3-Mode Dial (PHOTO · VIDEO · MOTION PHOTO) */}
      <div className="w-full max-w-md flex items-end justify-center gap-6 sm:gap-9">
        {DIAL_MODES.map((m) => {
          const active = dialMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelectDialMode(m.id)}
              className="flex flex-col items-center gap-1 py-0.5 cursor-pointer group min-w-0"
            >
              <span
                className={`w-1 h-1 rounded-full transition-opacity duration-150 ${
                  active ? 'bg-[#facc15] opacity-100' : 'opacity-0'
                }`}
              />
              <span
                className={`text-[10px] sm:text-[11px] font-semibold tracking-[0.09em] uppercase whitespace-nowrap transition-colors duration-150 ${
                  active ? 'text-[#facc15]' : 'text-zinc-400 group-hover:text-zinc-200'
                }`}
              >
                {m.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Classic 3-Slot Bottom Camera Controls: Gallery · White-Ring Shutter · 3-Circle Filters */}
      <div className="w-full max-w-md flex items-center justify-between gap-4">
        {/* Left: Square Gallery Thumbnail */}
        <div className="flex-1 flex items-center justify-start min-w-0">
          <button
            type="button"
            onClick={onOpenGallery}
            className="w-11 h-11 rounded-[4px] border border-white/25 bg-[#121210] overflow-hidden flex items-center justify-center text-zinc-300 hover:border-white/60 transition-colors cursor-pointer relative shrink-0"
            title="Open Photo & Reel Gallery"
            aria-label="Open Gallery"
          >
            {captures[0] && captures[0].kind === 'photo' ? (
              <img src={captures[0].primaryUrl} alt="Latest capture" className="w-full h-full object-cover" />
            ) : (
              <Film className="w-4 h-4 text-zinc-400" />
            )}
          </button>
        </div>

        {/* Center: Classic White-Ring Shutter Button */}
        <button
          type="button"
          onClick={onShutterAction}
          className={`w-[68px] h-[68px] rounded-full border-[3.5px] p-[3px] flex items-center justify-center transition-transform duration-150 active:scale-92 cursor-pointer shrink-0 bg-black ${
            isMotionShutter ? 'border-[#facc15]' : 'border-white'
          }`}
          title={
            isRedShutter
              ? isRecording
                ? 'Stop Recording'
                : 'Start Recording (Space)'
              : isMotionShutter
              ? 'Capture Motion Photo (Space)'
              : 'Capture Photo (Space)'
          }
          aria-label={
            isRedShutter
              ? isRecording
                ? 'Stop Recording'
                : 'Start Recording'
              : isMotionShutter
              ? 'Capture Motion Photo'
              : 'Capture Photo'
          }
        >
          <span
            className={`transition-all duration-150 flex items-center justify-center ${
              isRedShutter
                ? isRecording
                  ? 'w-6 h-6 rounded-[5px] bg-[#ef4444]'
                  : 'w-full h-full rounded-full bg-[#ef4444]'
                : 'w-full h-full rounded-full bg-white hover:bg-zinc-100'
            }`}
          >
            {isMotionShutter && !isRedShutter && (
              <span className="w-3.5 h-3.5 rounded-full border border-[#eab308]/80" />
            )}
          </span>
        </button>

        {/* Right: Classic 3-Circle Filter Carousel Toggle */}
        <div className="flex-1 flex items-center justify-end min-w-0">
          <button
            type="button"
            onClick={onOpenFilters}
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              activePanel === 'filters' ? 'text-[#facc15]' : 'text-zinc-200 hover:text-white'
            }`}
            title="Live Film Filters"
            aria-label="Open Live Film Filters"
            aria-expanded={activePanel === 'filters'}
          >
            <svg viewBox="0 0 24 24" className="w-[22px] h-[22px]" fill="none" stroke="currentColor" strokeWidth="1.65">
              <circle cx="12" cy="8.2" r="4.1" />
              <circle cx="8.6" cy="14.4" r="4.1" />
              <circle cx="15.4" cy="14.4" r="4.1" />
            </svg>
          </button>
        </div>
      </div>

      {/* Subtle Secondary Settings Entry Links (Optics · Darkroom · Presets) */}
      <nav aria-label="Secondary Camera Studio Panels" className="flex items-center justify-center gap-5 sm:gap-6 pt-0.5">
        <button
          type="button"
          onClick={onToggleOptics}
          className={`text-[10px] font-medium tracking-[0.14em] uppercase transition-colors cursor-pointer whitespace-nowrap py-1 px-1 ${
            activePanel === 'optics' ? 'text-[#facc15]' : 'text-zinc-500 hover:text-zinc-200'
          }`}
        >
          Optics
        </button>
        <span className="text-zinc-700 text-[10px]" aria-hidden="true">·</span>
        <button
          type="button"
          onClick={onToggleDarkroom}
          className={`text-[10px] font-medium tracking-[0.14em] uppercase transition-colors cursor-pointer whitespace-nowrap py-1 px-1 ${
            activePanel === 'darkroom' ? 'text-[#facc15]' : 'text-zinc-500 hover:text-zinc-200'
          }`}
        >
          Darkroom
        </button>
        <span className="text-zinc-700 text-[10px]" aria-hidden="true">·</span>
        <button
          type="button"
          onClick={onTogglePresets}
          className={`text-[10px] font-medium tracking-[0.14em] uppercase transition-colors cursor-pointer whitespace-nowrap py-1 px-1 ${
            activePanel === 'presets' ? 'text-[#facc15]' : 'text-zinc-500 hover:text-zinc-200'
          }`}
        >
          Presets
        </button>
      </nav>
    </footer>
  );
};
