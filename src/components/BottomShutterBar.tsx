import React, { useEffect, useRef } from 'react';
import { Film, Settings } from 'lucide-react';
import { CameraDialMode, CaptureItem } from '../types/camera';

export type { CameraDialMode };

interface BottomShutterBarProps {
  dialMode: CameraDialMode;
  captureKind: 'photo' | 'video';
  isRecording: boolean;
  leActive?: boolean;
  leIsBulb?: boolean;
  panoActive?: boolean;
  timedBurstActive?: boolean;
  activeShutterLabel?: string;
  captures: CaptureItem[];
  activePanel: 'none' | 'filters' | 'darkroom' | 'optics' | 'presets';
  onSelectDialMode: (mode: CameraDialMode) => void;
  onShutterAction: () => void;
  onOpenGallery: () => void;
  onOpenFilters: () => void;
  onOpenTimedBurstSettings?: () => void;
  onToggleOptics: () => void;
  onToggleDarkroom: () => void;
  onTogglePresets: () => void;
}

const DIAL_MODES: { id: CameraDialMode; label: string }[] = [
  { id: 'timelapse', label: 'TIME-LAPSE' },
  { id: 'slomo', label: 'SLO-MO' },
  { id: 'video', label: 'VIDEO' },
  { id: 'photo', label: 'PHOTO' },
  { id: 'motion_photo', label: 'MOTION PHOTO' },
  { id: 'pano', label: 'PANO' },
  { id: 'timed_burst', label: 'TIMED BURST' },
];

export const BottomShutterBar: React.FC<BottomShutterBarProps> = ({
  dialMode,
  captureKind,
  isRecording,
  leActive = false,
  leIsBulb = false,
  panoActive = false,
  timedBurstActive = false,
  activeShutterLabel,
  captures,
  activePanel,
  onSelectDialMode,
  onShutterAction,
  onOpenGallery,
  onOpenFilters,
  onOpenTimedBurstSettings,
  onToggleOptics,
  onToggleDarkroom,
  onTogglePresets,
}) => {
  const dialScrollRef = useRef<HTMLDivElement | null>(null);
  const isRedShutter = captureKind === 'video';
  const isMotionShutter = dialMode === 'motion_photo';
  const isPanoMode = dialMode === 'pano';
  const isTimedBurstMode = dialMode === 'timed_burst';

  // Center the active dial mode directly above the Shutter button (PHOTO sits at center on load)
  useEffect(() => {
    const container = dialScrollRef.current;
    if (!container) return;
    const activeBtn = container.querySelector<HTMLElement>(`[data-dial-mode="${dialMode}"]`);
    if (activeBtn) {
      const targetLeft =
        activeBtn.offsetLeft + activeBtn.offsetWidth / 2 - container.clientWidth / 2;
      container.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }
  }, [dialMode]);

  return (
    <footer
      aria-label="Camera Shutter and Mode Controls"
      className="shrink-0 bg-black px-3 sm:px-6 pt-1.5 pb-[max(0.85rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-2.5 select-none"
    >
      {/* Centered Mode Dial: TIME-LAPSE · SLO-MO · VIDEO · [PHOTO] · MOTION PHOTO · PANO · TIMED BURST */}
      <div className="relative w-full max-w-lg flex items-center justify-center">
        <div
          ref={dialScrollRef}
          className="w-full flex items-end gap-5 sm:gap-7 overflow-x-auto no-scrollbar px-[34%] sm:px-[36%] snap-x"
        >
          {DIAL_MODES.map((m) => {
            const active = dialMode === m.id;
            return (
              <button
                key={m.id}
                data-dial-mode={m.id}
                type="button"
                onClick={() => onSelectDialMode(m.id)}
                className="flex flex-col items-center gap-1 py-0.5 cursor-pointer group shrink-0 snap-center"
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
      </div>

      {/* Classic 3-Slot Bottom Camera Controls: Gallery · White-Ring Shutter · Filters (+ Timed Burst Gear) */}
      <div className="w-full max-w-md flex items-center justify-between gap-4 px-1">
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
            leActive || panoActive || timedBurstActive
              ? 'border-[#facc15] animate-pulse'
              : isMotionShutter || isTimedBurstMode
              ? 'border-[#facc15]'
              : 'border-white'
          }`}
          title={
            isRedShutter
              ? isRecording
                ? 'Stop Recording'
                : `Start ${dialMode === 'timelapse' ? 'Time-Lapse' : dialMode === 'slomo' ? 'Slo-Mo' : 'Video'} Recording (Space)`
              : timedBurstActive
              ? 'Stop Timed Burst (Space)'
              : isTimedBurstMode
              ? 'Start Timed Burst (Space)'
              : panoActive
              ? 'Finish Panorama (Space)'
              : isPanoMode
              ? 'Start Panorama (Space)'
              : leActive
              ? leIsBulb
                ? 'Finish Bulb Exposure (Space)'
                : 'Long Exposure In Progress'
              : activeShutterLabel && activeShutterLabel !== 'AUTO'
              ? `Capture ${activeShutterLabel} Exposure (Space)`
              : isMotionShutter
              ? 'Capture Motion Photo (Space)'
              : 'Capture Photo (Space)'
          }
          aria-label={
            isRedShutter
              ? isRecording
                ? 'Stop Recording'
                : 'Start Recording'
              : timedBurstActive
              ? 'Stop Timed Burst'
              : isTimedBurstMode
              ? 'Start Timed Burst'
              : panoActive
              ? 'Finish Panorama'
              : isPanoMode
              ? 'Start Panorama'
              : leActive
              ? leIsBulb
                ? 'Finish Bulb Exposure'
                : 'Long Exposure In Progress'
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
                : timedBurstActive
                ? 'w-6 h-6 rounded-[5px] bg-[#facc15]'
                : panoActive
                ? 'w-6 h-6 rounded-[5px] bg-white'
                : leActive && leIsBulb
                ? 'w-6 h-6 rounded-[5px] bg-[#facc15]'
                : leActive
                ? 'w-full h-full rounded-full bg-[#facc15]/90'
                : 'w-full h-full rounded-full bg-white hover:bg-zinc-100'
            }`}
          >
            {isMotionShutter && !isRedShutter && !leActive && (
              <span className="w-3.5 h-3.5 rounded-full border border-[#eab308]/80" />
            )}
            {isTimedBurstMode && !timedBurstActive && !isRedShutter && !leActive && (
              <span className="text-[9px] font-mono font-bold text-black tracking-tight">TB</span>
            )}
            {isRedShutter && !isRecording && dialMode === 'slomo' && (
              <span className="text-[9px] font-mono font-bold text-white/95 tracking-tight">SLO</span>
            )}
            {isRedShutter && !isRecording && dialMode === 'timelapse' && (
              <span className="text-[9px] font-mono font-bold text-white/95 tracking-tight">TL</span>
            )}
          </span>
        </button>

        {/* Right: Timed Burst Settings Gear (when selected) + Classic 3-Circle Filter Carousel Toggle */}
        <div className="flex-1 flex items-center justify-end gap-1.5 min-w-0">
          {isTimedBurstMode && onOpenTimedBurstSettings && (
            <button
              type="button"
              onClick={onOpenTimedBurstSettings}
              className="w-10 h-10 rounded-full border border-[#facc15]/45 bg-[#facc15]/12 text-[#facc15] hover:bg-[#facc15]/22 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="Timed Burst Settings"
              aria-label="Timed Burst Settings"
            >
              <Settings className="w-[18px] h-[18px] stroke-[1.85]" />
            </button>
          )}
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
