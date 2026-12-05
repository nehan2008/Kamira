import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FILTER_CATALOG,
  FILTER_CATEGORIES,
  FilterCategory,
} from '../types/camera';
import { renderAsciiAndBrailleModes, renderVisualModes } from '../engine/filtersAndViewfinder';

interface FilterCarouselProps {
  open: boolean;
  mode: string;
  isLiveCam: boolean;
  sourceCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  webcamVideoRef: React.RefObject<HTMLVideoElement | null>;
  inputType: 'demo' | 'image' | 'webcam';
  facingMode: 'user' | 'environment';
  onSelectMode: (modeId: string) => void;
  onClose: () => void;
}

const ASCII_MODES = new Set(['mono', 'phosphor', 'amber', 'invert', 'braille']);

export const FilterCarousel: React.FC<FilterCarouselProps> = ({
  open,
  mode,
  isLiveCam,
  sourceCanvasRef,
  webcamVideoRef,
  inputType,
  facingMode,
  onSelectMode,
  onClose,
}) => {
  const [category, setCategory] = useState<FilterCategory>('all');
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [mounted, setMounted] = useState(false);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const thumbsCacheRef = useRef<{ key: string; map: Record<string, string> }>({ key: '', map: {} });
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const effCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const outCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const dragRef = useRef({
    active: false,
    locked: false,
    startX: 0,
    startY: 0,
    currentY: 0,
    lastTime: 0,
    velocityY: 0,
  });

  const visibleFilters = useMemo(() => {
    if (category === 'all') return FILTER_CATALOG;
    const orig = FILTER_CATALOG.find((f) => f.id === 'original');
    const matched = FILTER_CATALOG.filter((f) => f.id !== 'original' && f.tags.includes(category));
    if (category === 'original') return orig ? [orig] : [];
    return orig ? [orig, ...matched] : matched;
  }, [category]);

  useEffect(() => {
    if (open) {
      setMounted(false);
      const id = requestAnimationFrame(() => setMounted(true));
      return () => cancelAnimationFrame(id);
    } else {
      setMounted(false);
    }
  }, [open]);

  // Center active filter into view when opened
  useEffect(() => {
    if (!open || !stripRef.current) return;
    const activeEl = stripRef.current.querySelector<HTMLElement>(`[data-filter-id="${mode}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [open, category, mode]);

  const dismissAnimated = useCallback(() => {
    const el = panelRef.current;
    if (el) {
      el.style.transition = 'transform 170ms cubic-bezier(0.32, 0.72, 0, 1), opacity 170ms ease';
      el.style.transform = 'translate3d(0, 100%, 0)';
      el.style.opacity = '0';
    }
    setTimeout(() => onClose(), 165);
  }, [onClose]);

  // Drag downward on carousel handle/header to dismiss
  useEffect(() => {
    if (!open) return;

    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d.active) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (!d.locked) {
        if (Math.abs(dx) > 7 && Math.abs(dx) > Math.abs(dy)) {
          d.active = false;
          return;
        }
        if (dy > 6 && dy > Math.abs(dx) * 1.2) {
          d.locked = true;
          if (panelRef.current) panelRef.current.style.transition = 'none';
        }
      }
      if (d.locked) {
        const now = performance.now();
        const dt = Math.max(1, now - d.lastTime);
        const y = Math.max(0, dy);
        d.velocityY = (y - d.currentY) / dt;
        d.currentY = y;
        d.lastTime = now;
        if (panelRef.current) {
          panelRef.current.style.transform = `translate3d(0, ${y}px, 0)`;
        }
      }
    };

    const onUp = () => {
      const d = dragRef.current;
      if (!d.active) return;
      d.active = false;
      if (!d.locked) return;
      d.locked = false;

      if (d.currentY > 64 || (d.currentY > 24 && d.velocityY > 0.35)) {
        dismissAnimated();
      } else if (panelRef.current) {
        panelRef.current.style.transition = 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)';
        panelRef.current.style.transform = 'translate3d(0, 0, 0)';
      }
      d.currentY = 0;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [open, dismissAnimated]);

  // Generate cached visual preview thumbnails smoothly without stalling slide animations or 60fps viewfinder
  useEffect(() => {
    if (!open) return;

    if (!baseCanvasRef.current) baseCanvasRef.current = document.createElement('canvas');
    if (!fxCanvasRef.current) fxCanvasRef.current = document.createElement('canvas');
    if (!effCanvasRef.current) effCanvasRef.current = document.createElement('canvas');
    if (!outCanvasRef.current) outCanvasRef.current = document.createElement('canvas');

    const SIZE = 48;
    const baseC = baseCanvasRef.current;
    const fxC = fxCanvasRef.current;
    const effC = effCanvasRef.current;
    const outC = outCanvasRef.current;
    baseC.width = SIZE;
    baseC.height = SIZE;
    fxC.width = SIZE;
    fxC.height = SIZE;
    outC.width = SIZE;
    outC.height = SIZE;

    const srcKey = `${inputType}:${facingMode}:${sourceCanvasRef.current?.width || 0}x${sourceCanvasRef.current?.height || 0}`;
    if (thumbsCacheRef.current.key !== srcKey) {
      thumbsCacheRef.current = { key: srcKey, map: {} };
    }

    let cancelled = false;
    let rafId = 0;
    let startDelayId: ReturnType<typeof setTimeout> | null = null;

    const captureBaseSnapshot = (): boolean => {
      const bCtx = baseC.getContext('2d', { willReadFrequently: true });
      if (!bCtx) return false;
      const vid = webcamVideoRef.current;
      const src = sourceCanvasRef.current;

      let sw = 0;
      let sh = 0;
      let drawable: CanvasImageSource | null = null;
      let mirrorX = false;

      if (inputType === 'webcam' && vid && vid.readyState >= 2 && vid.videoWidth > 0) {
        sw = vid.videoWidth;
        sh = vid.videoHeight;
        drawable = vid;
        mirrorX = facingMode === 'user';
      } else if (src && src.width > 0 && src.height > 0) {
        sw = src.width;
        sh = src.height;
        drawable = src;
      }

      if (!drawable || sw <= 0 || sh <= 0) return false;

      const side = Math.min(sw, sh);
      const sx = (sw - side) * 0.5;
      const sy = (sh - side) * 0.42;

      bCtx.save();
      if (mirrorX) {
        bCtx.translate(SIZE, 0);
        bCtx.scale(-1, 1);
      }
      bCtx.drawImage(drawable, sx, sy, side, side, 0, 0, SIZE, SIZE);
      bCtx.restore();
      return true;
    };

    const runBatchRender = (forceAllVisible = false) => {
      if (cancelled) return;
      if (!captureBaseSnapshot()) {
        rafId = requestAnimationFrame(() => runBatchRender(forceAllVisible));
        return;
      }

      const outCtx = outC.getContext('2d', { alpha: false });
      if (!outCtx) return;

      const queue = forceAllVisible
        ? visibleFilters
        : visibleFilters.filter((f) => !thumbsCacheRef.current.map[f.id]);

      if (queue.length === 0) return;

      let cursor = 0;
      const step = () => {
        if (cancelled) return;
        const batchUpdates: Record<string, string> = {};
        const now = performance.now();
        const BATCH_SIZE = 2;

        for (let k = 0; k < BATCH_SIZE && cursor < queue.length; k++, cursor++) {
          const item = queue[cursor];
          if (ASCII_MODES.has(item.id)) {
            renderAsciiAndBrailleModes(outCtx, baseC, SIZE, SIZE, item.id, 34, 1.28, 0.05);
          } else {
            renderVisualModes(outCtx, baseC, fxC, effC, SIZE, SIZE, item.id, now, { x: 0.5, y: 0.45 });
          }
          const url = outC.toDataURL('image/jpeg', 0.68);
          batchUpdates[item.id] = url;
          thumbsCacheRef.current.map[item.id] = url;
        }

        setThumbs((prev) => ({ ...prev, ...batchUpdates }));

        if (cursor < queue.length) {
          rafId = requestAnimationFrame(step);
        }
      };

      rafId = requestAnimationFrame(step);
    };

    startDelayId = setTimeout(() => {
      if (!cancelled) runBatchRender(false);
    }, 140);

    const refreshId = isLiveCam
      ? setInterval(() => {
          if (!cancelled) runBatchRender(true);
        }, 2200)
      : null;

    return () => {
      cancelled = true;
      if (startDelayId) clearTimeout(startDelayId);
      cancelAnimationFrame(rafId);
      if (refreshId) clearInterval(refreshId);
    };
  }, [open, visibleFilters, isLiveCam, inputType, facingMode, sourceCanvasRef, webcamVideoRef]);

  if (!open) return null;

  return (
    <section
      ref={panelRef}
      aria-label="Live Filter Selector"
      onPointerDown={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-horizontal-scroll]')) return;
        dragRef.current = {
          active: true,
          locked: false,
          startX: e.clientX,
          startY: e.clientY,
          currentY: 0,
          lastTime: performance.now(),
          velocityY: 0,
        };
      }}
      className={`w-full bg-[#0d0d0c]/96 border-t border-white/10 pt-1.5 pb-2 select-none will-change-transform transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        mounted ? 'translate-y-0' : 'translate-y-4 opacity-0'
      }`}
    >
      {/* Subtle swipe-down bar */}
      <div className="flex justify-center pb-1.5 cursor-grab active:cursor-grabbing touch-none">
        <span className="w-8 h-1 rounded-full bg-white/20" />
      </div>

      {/* Category Switcher (Horizontally scrollable, single-line controls) */}
      <div
        data-horizontal-scroll
        className="flex items-center gap-1.5 px-3 pb-2 overflow-x-auto no-scrollbar"
      >
        {FILTER_CATEGORIES.map((cat) => {
          const active = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`h-6 px-2.5 rounded-full text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#facc15] text-black font-semibold'
                  : 'text-zinc-400 hover:text-white bg-white/5'
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Classic iPhone 6 Horizontally Scrollable Filter Preview Thumbnails */}
      <div
        ref={stripRef}
        data-horizontal-scroll
        className="flex items-start gap-2.5 px-3 overflow-x-auto no-scrollbar snap-x"
      >
        {visibleFilters.map((f) => {
          const active = mode === f.id;
          const thumbSrc = thumbs[f.id];
          return (
            <button
              key={f.id}
              data-filter-id={f.id}
              type="button"
              onClick={() => onSelectMode(f.id)}
              className="flex flex-col items-center gap-1.5 shrink-0 snap-center cursor-pointer group"
            >
              <div
                className={`w-[66px] h-[66px] sm:w-[72px] sm:h-[72px] rounded-[4px] overflow-hidden bg-[#171715] transition-all duration-150 ${
                  active
                    ? 'ring-2 ring-[#facc15] ring-offset-1 ring-offset-black'
                    : 'ring-1 ring-white/15 group-hover:ring-white/40'
                }`}
              >
                {thumbSrc ? (
                  <img
                    src={thumbSrc}
                    alt={f.label}
                    className="w-full h-full object-cover block"
                    draggable={false}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[10px] font-mono text-zinc-500">
                    {f.code}
                  </div>
                )}
              </div>
              <span
                className={`text-[10px] sm:text-[11px] leading-tight max-w-[76px] truncate whitespace-nowrap transition-colors ${
                  active ? 'text-[#facc15] font-semibold' : 'text-zinc-300 group-hover:text-white'
                }`}
              >
                {f.label}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
