import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Film, Settings } from 'lucide-react';
import { CameraDialMode, CaptureItem } from '../types/camera';
import { triggerHaptic } from '../engine/haptics';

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
  captureFlashNonce?: number;
  captureFlashVariant?: 'photo' | 'video-start' | 'video-stop' | 'burst';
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

export const BottomShutterBar: React.FC<BottomShutterBarProps> = React.memo(({
  dialMode,
  captureKind,
  isRecording,
  leActive = false,
  leIsBulb = false,
  panoActive = false,
  timedBurstActive = false,
  activeShutterLabel,
  captureFlashNonce = 0,
  captureFlashVariant = 'photo',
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
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const offsetsRef = useRef<number[]>(new Array(DIAL_MODES.length).fill(0));
  const wheelLockUntilRef = useRef<number>(0);
  const suppressClickUntilRef = useRef<number>(0);
  const hasMeasuredRef = useRef<boolean>(false);

  const onSelectDialModeRef = useRef(onSelectDialMode);
  onSelectDialModeRef.current = onSelectDialMode;
  const dialModeRef = useRef(dialMode);
  dialModeRef.current = dialMode;

  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);

  const dragRef = useRef<{
    active: boolean;
    dragging: boolean;
    startX: number;
    startY: number;
    startOffset: number;
    currentX: number;
    lastX: number;
    lastTime: number;
    vx: number;
    startIdx: number;
    hoverIdx: number;
  }>({
    active: false,
    dragging: false,
    startX: 0,
    startY: 0,
    startOffset: 0,
    currentX: 0,
    lastX: 0,
    lastTime: 0,
    vx: 0,
    startIdx: 3,
    hoverIdx: 3,
  });

  const activeIdx = Math.max(
    0,
    DIAL_MODES.findIndex((m) => m.id === dialMode)
  );
  const highlightedIdx = previewIdx !== null ? previewIdx : activeIdx;

  const isRedShutter = captureKind === 'video';
  const isMotionShutter = dialMode === 'motion_photo';
  const isPanoMode = dialMode === 'pano';
  const isTimedBurstMode = dialMode === 'timed_burst';

  const measureOffsets = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const vpCenter = vp.clientWidth * 0.5;
    const next = offsetsRef.current;
    for (let i = 0; i < DIAL_MODES.length; i++) {
      const btn = btnRefs.current[i];
      if (btn) {
        next[i] = vpCenter - (btn.offsetLeft + btn.offsetWidth * 0.5);
      }
    }
  }, []);

  const applyTrackTransform = useCallback((x: number, animate: boolean) => {
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = animate
      ? 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)'
      : 'none';
    track.style.transform = `translate3d(${x}px, 0, 0)`;
  }, []);

  const findNearestIndex = useCallback((offsetX: number): number => {
    const offsets = offsetsRef.current;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < DIAL_MODES.length; i++) {
      const dist = Math.abs(offsets[i] - offsetX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }, []);

  const syncCenterOffset = useCallback(
    (animate: boolean) => {
      measureOffsets();
      applyTrackTransform(offsetsRef.current[activeIdx] ?? 0, animate);
    },
    [activeIdx, applyTrackTransform, measureOffsets]
  );

  // Center active mode smoothly whenever dialMode changes
  useLayoutEffect(() => {
    if (dragRef.current.active && dragRef.current.dragging) return;
    const animate = hasMeasuredRef.current;
    syncCenterOffset(animate);
    hasMeasuredRef.current = true;
  }, [activeIdx, syncCenterOffset]);

  // Re-measure & re-center without jump on resize or font readiness
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const ro = new ResizeObserver(() => {
      if (!dragRef.current.dragging) {
        syncCenterOffset(false);
      } else {
        measureOffsets();
      }
    });
    ro.observe(vp);
    let cancelled = false;
    document.fonts?.ready?.then(() => {
      if (!cancelled && !dragRef.current.dragging) {
        syncCenterOffset(false);
      }
    });
    return () => {
      cancelled = true;
      ro.disconnect();
    };
  }, [measureOffsets, syncCenterOffset]);

  // Unified Pointer Drag & Momentum Snap (single lifetime registration, zero DOM reflows on pointermove)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d.active) return;

      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;

      if (!d.dragging) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.35) {
          d.active = false;
          return;
        }
        if (Math.abs(dx) > 5) {
          d.dragging = true;
          setIsDragging(true);
        } else {
          return;
        }
      }

      const offsets = offsetsRef.current;
      const maxOffset = offsets[0] ?? 0;
      const minOffset = offsets[DIAL_MODES.length - 1] ?? 0;
      let rawX = d.startOffset + dx;

      // Rubber-band resistance beyond ends
      if (rawX > maxOffset) {
        rawX = maxOffset + (rawX - maxOffset) * 0.28;
      } else if (rawX < minOffset) {
        rawX = minOffset + (rawX - minOffset) * 0.28;
      }

      const now = performance.now();
      const dt = Math.max(1, now - d.lastTime);
      const instVx = (rawX - d.lastX) / dt;
      d.vx = d.vx * 0.55 + instVx * 0.45;
      d.lastX = rawX;
      d.lastTime = now;
      d.currentX = rawX;

      applyTrackTransform(rawX, false);

      const nearest = findNearestIndex(rawX);
      if (nearest !== d.hoverIdx) {
        d.hoverIdx = nearest;
        setPreviewIdx(nearest);
        triggerHaptic('dial');
      }
    };

    const onUp = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d.active) return;
      d.active = false;

      if (!d.dragging) return;
      d.dragging = false;
      suppressClickUntilRef.current = performance.now() + 250;

      const dx = e.clientX - d.startX;
      const projected = d.currentX + d.vx * 95;
      let targetIdx = findNearestIndex(projected);

      // Crisp short flick always steps smoothly by one mode
      if (targetIdx === d.startIdx && (Math.abs(dx) >= 24 || Math.abs(d.vx) >= 0.24)) {
        const dir = dx < 0 ? 1 : -1;
        targetIdx = Math.max(0, Math.min(DIAL_MODES.length - 1, d.startIdx + dir));
      }

      setIsDragging(false);
      setPreviewIdx(null);
      applyTrackTransform(offsetsRef.current[targetIdx] ?? 0, true);

      const nextMode = DIAL_MODES[targetIdx]?.id;
      if (nextMode && nextMode !== dialModeRef.current) {
        onSelectDialModeRef.current(nextMode);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [applyTrackTransform, findNearestIndex]);

  return (
    <footer
      aria-label="Camera Shutter and Mode Controls"
      className="shrink-0 bg-black px-3 sm:px-6 pt-1 pb-[max(0.85rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-2 select-none"
    >
      {/* iPhone-Style Swipeable Centered Mode Dial */}
      <div
        ref={viewportRef}
        role="tablist"
        aria-label="Camera Mode Selector — swipe left or right"
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          measureOffsets();
          const startOffset = offsetsRef.current[activeIdx] ?? 0;
          dragRef.current = {
            active: true,
            dragging: false,
            startX: e.clientX,
            startY: e.clientY,
            startOffset,
            currentX: startOffset,
            lastX: startOffset,
            lastTime: performance.now(),
            vx: 0,
            startIdx: activeIdx,
            hoverIdx: activeIdx,
          };
        }}
        onWheel={(e) => {
          const dominant = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
          if (Math.abs(dominant) < 10) return;
          const now = performance.now();
          if (now < wheelLockUntilRef.current) return;
          wheelLockUntilRef.current = now + 180;
          const step = dominant > 0 ? 1 : -1;
          const nextIdx = Math.max(0, Math.min(DIAL_MODES.length - 1, activeIdx + step));
          if (nextIdx !== activeIdx) {
            onSelectDialModeRef.current(DIAL_MODES[nextIdx].id);
          }
        }}
        className={`relative w-full max-w-lg min-h-[42px] overflow-hidden mode-dial-mask touch-none flex items-center ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {/* Fixed center yellow marker dot */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-[#facc15] z-10"
        />

        <div
          ref={trackRef}
          className="relative flex items-end gap-5 sm:gap-7 pt-2.5 pb-1 will-change-transform"
        >
          {DIAL_MODES.map((m, idx) => {
            const active = highlightedIdx === idx;
            return (
              <button
                key={m.id}
                ref={(el) => {
                  btnRefs.current[idx] = el;
                }}
                data-dial-mode={m.id}
                role="tab"
                aria-selected={dialMode === m.id}
                type="button"
                onClick={() => {
                  if (performance.now() < suppressClickUntilRef.current) return;
                  onSelectDialModeRef.current(m.id);
                }}
                className="flex flex-col items-center justify-center py-1 px-1 cursor-pointer group shrink-0"
              >
                <span
                  className={`text-[11px] sm:text-[11.5px] font-semibold tracking-[0.09em] uppercase whitespace-nowrap transition-all duration-150 ${
                    active
                      ? 'text-[#facc15] scale-[1.05]'
                      : 'text-zinc-400 group-hover:text-zinc-200'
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

        {/* Center: Classic White-Ring Shutter Button + Smooth Expanding Capture Halo */}
        <div className="relative flex items-center justify-center shrink-0">
          {captureFlashNonce > 0 && (
            <span
              key={captureFlashNonce}
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 rounded-full border-2 shutter-ring-ripple ${
                captureFlashVariant === 'video-start'
                  ? 'border-[#ef4444]'
                  : captureFlashVariant === 'video-stop'
                  ? 'border-[#facc15]'
                  : 'border-white'
              }`}
            />
          )}
          <button
            type="button"
            onClick={onShutterAction}
            className={`relative w-[68px] h-[68px] rounded-full border-[3.5px] p-[3px] flex items-center justify-center transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-[0.91] cursor-pointer shrink-0 bg-black ${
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
              className={`transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] flex items-center justify-center ${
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
        </div>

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
});

BottomShutterBar.displayName = 'BottomShutterBar';
