import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { triggerHaptic } from '../engine/haptics';

interface ZoomControlBarProps {
  zoom: number;
  minZoom: number;
  maxZoom: number;
  shortcuts: number[];
  hwZoomSupported: boolean;
  isPinching: boolean;
  subscribeZoom?: (listener: (nextZoom: number, continuous: boolean) => void) => () => void;
  onZoomChange: (nextZoom: number, isContinuous: boolean) => void;
}

const RULER_TICKS = 25;

function clampZoom(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function formatZoomReadout(z: number): string {
  const rounded = Math.round(z * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded.toFixed(0)}×` : `${z.toFixed(1)}×`;
}

function pickClosestShortcut(z: number, stops: number[]): number {
  let best = stops[0] ?? 1;
  let bestDiff = Infinity;
  for (const s of stops) {
    const diff = Math.abs(z - s);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = s;
    }
  }
  return best;
}

export const ZoomControlBar: React.FC<ZoomControlBarProps> = React.memo(({
  zoom,
  minZoom,
  maxZoom,
  shortcuts,
  hwZoomSupported,
  isPinching,
  subscribeZoom,
  onZoomChange,
}) => {
  const [isSliding, setIsSliding] = useState(false);
  const [showHudBadge, setShowHudBadge] = useState(false);
  const [committedZoom, setCommittedZoom] = useState(zoom);

  const barRef = useRef<HTMLDivElement | null>(null);
  const barWidthRef = useRef<number>(220);
  const badgeTextRef = useRef<HTMLDivElement | null>(null);
  const needleRef = useRef<HTMLSpanElement | null>(null);
  const chipRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const hideBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const glideRafRef = useRef<number>(0);
  const suppressTapUntilRef = useRef<number>(0);

  const safeMin = Math.max(0.5, Math.min(1.0, minZoom));
  const safeMax = Math.max(safeMin + 0.5, maxZoom);
  const latestZoomRef = useRef<number>(clampZoom(zoom, safeMin, safeMax));

  const dragRef = useRef<{
    active: boolean;
    sliding: boolean;
    startX: number;
    startZoom: number;
    lastStopTick: number;
  }>({
    active: false,
    sliding: false,
    startX: 0,
    startZoom: zoom,
    lastStopTick: zoom,
  });

  const visibleShortcuts = useMemo(() => {
    const stops = new Set<number>();
    if (safeMin < 0.9) {
      stops.add(Number(safeMin.toFixed(1)));
    }
    for (const s of shortcuts) {
      if (s >= safeMin - 0.02 && s <= safeMax + 0.02) {
        stops.add(Number(clampZoom(s, safeMin, safeMax).toFixed(1)));
      }
    }
    return Array.from(stops).sort((a, b) => a - b);
  }, [safeMax, safeMin, shortcuts]);

  const activeChipRef = useRef<number>(pickClosestShortcut(latestZoomRef.current, visibleShortcuts));

  const applyLiveDomZoom = useCallback(
    (z: number) => {
      const clamped = clampZoom(z, safeMin, safeMax);
      latestZoomRef.current = clamped;

      if (badgeTextRef.current) {
        badgeTextRef.current.textContent = `${clamped.toFixed(1)}×${hwZoomSupported ? ' · OPT' : ''}`;
      }
      if (needleRef.current) {
        const span = Math.log(safeMax / safeMin);
        const ratio = span > 0 ? clampZoom(Math.log(clamped / safeMin) / span, 0, 1) : 0;
        needleRef.current.style.left = `${4 + ratio * 92}%`;
      }
      if (barRef.current) {
        barRef.current.setAttribute('aria-valuenow', clamped.toFixed(2));
        barRef.current.setAttribute('aria-valuetext', `${clamped.toFixed(1)}x`);
      }

      const nextClosest = pickClosestShortcut(clamped, visibleShortcuts);
      const prevClosest = activeChipRef.current;
      if (prevClosest !== nextClosest) {
        const prevBtn = chipRefs.current[prevClosest];
        if (prevBtn) {
          prevBtn.textContent = `${prevClosest}×`;
          prevBtn.classList.remove('text-[#facc15]', 'font-semibold', 'bg-white/14', 'scale-[1.03]');
          prevBtn.classList.add('text-zinc-400', 'hover:text-white');
        }
        activeChipRef.current = nextClosest;
      }

      const activeBtn = chipRefs.current[nextClosest];
      if (activeBtn) {
        const isExact = Math.abs(clamped - nextClosest) < 0.09;
        activeBtn.textContent = isExact ? `${nextClosest}×` : formatZoomReadout(clamped);
        activeBtn.classList.add('text-[#facc15]', 'font-semibold', 'bg-white/14', 'scale-[1.03]');
        activeBtn.classList.remove('text-zinc-400', 'hover:text-white');
      }
    },
    [hwZoomSupported, safeMax, safeMin, visibleShortcuts]
  );

  // Sync external committed prop updates
  useEffect(() => {
    const clamped = clampZoom(zoom, safeMin, safeMax);
    setCommittedZoom(clamped);
    applyLiveDomZoom(clamped);
  }, [applyLiveDomZoom, safeMax, safeMin, zoom]);

  // Subscribe to lock-free continuous zoom stream (pinch / auto-frame) without parent React re-renders
  useEffect(() => {
    if (!subscribeZoom) return;
    return subscribeZoom((nextZoom, continuous) => {
      applyLiveDomZoom(nextZoom);
      if (!continuous) {
        setCommittedZoom(clampZoom(nextZoom, safeMin, safeMax));
      }
    });
  }, [applyLiveDomZoom, safeMax, safeMin, subscribeZoom]);

  // Cache bar width without reading layout in pointermove
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    barWidthRef.current = Math.max(160, el.clientWidth || 220);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      barWidthRef.current = Math.max(160, el.clientWidth || 220);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [visibleShortcuts.length, hwZoomSupported]);

  const revealBadgeTemporarily = useCallback(() => {
    setShowHudBadge(true);
    if (hideBadgeTimerRef.current) clearTimeout(hideBadgeTimerRef.current);
    hideBadgeTimerRef.current = setTimeout(() => {
      setShowHudBadge(false);
    }, 850);
  }, []);

  useEffect(() => {
    if (isPinching) {
      setShowHudBadge(true);
      if (hideBadgeTimerRef.current) clearTimeout(hideBadgeTimerRef.current);
    } else if (showHudBadge && !isSliding) {
      hideBadgeTimerRef.current = setTimeout(() => {
        setShowHudBadge(false);
      }, 650);
    }
  }, [isPinching, isSliding, showHudBadge]);

  useEffect(() => {
    return () => {
      if (hideBadgeTimerRef.current) clearTimeout(hideBadgeTimerRef.current);
      if (glideRafRef.current) cancelAnimationFrame(glideRafRef.current);
    };
  }, []);

  const animateToPreset = useCallback(
    (target: number) => {
      const clampedTarget = clampZoom(target, safeMin, safeMax);
      if (glideRafRef.current) cancelAnimationFrame(glideRafRef.current);
      const from = latestZoomRef.current;
      if (Math.abs(clampedTarget - from) < 0.02) {
        applyLiveDomZoom(clampedTarget);
        setCommittedZoom(clampedTarget);
        onZoomChange(clampedTarget, false);
        triggerHaptic('dial');
        revealBadgeTemporarily();
        return;
      }

      triggerHaptic('dial');
      revealBadgeTemporarily();
      const started = performance.now();
      const durationMs = 155;

      const step = (now: number) => {
        const t = Math.min(1, (now - started) / durationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        const val = from + (clampedTarget - from) * eased;
        applyLiveDomZoom(val);
        onZoomChange(val, t < 1);
        if (t < 1) {
          glideRafRef.current = requestAnimationFrame(step);
        } else {
          glideRafRef.current = 0;
          setCommittedZoom(clampedTarget);
        }
      };
      glideRafRef.current = requestAnimationFrame(step);
    },
    [applyLiveDomZoom, onZoomChange, revealBadgeTemporarily, safeMax, safeMin]
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d.active) return;

      const dx = e.clientX - d.startX;
      if (!d.sliding && Math.abs(dx) > 4) {
        d.sliding = true;
        setIsSliding(true);
        setShowHudBadge(true);
        if (hideBadgeTimerRef.current) clearTimeout(hideBadgeTimerRef.current);
        if (glideRafRef.current) {
          cancelAnimationFrame(glideRafRef.current);
          glideRafRef.current = 0;
        }
      }

      if (!d.sliding) return;

      const barW = barWidthRef.current;
      // Logarithmic drag sensitivity: traversing ~barW spans most of [minZoom, maxZoom]
      const logSpan = Math.log(safeMax / safeMin);
      const factor = Math.exp((dx / (barW * 0.92)) * logSpan);
      const next = clampZoom(d.startZoom * factor, safeMin, safeMax);

      // Subtle tactile tick when crossing preset stops
      for (const stop of visibleShortcuts) {
        const crossedUp = d.lastStopTick < stop && next >= stop;
        const crossedDown = d.lastStopTick > stop && next <= stop;
        if (crossedUp || crossedDown) {
          triggerHaptic('dial');
          break;
        }
      }
      d.lastStopTick = next;

      applyLiveDomZoom(next);
      onZoomChange(next, true);
    };

    const onUp = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d.active) return;
      const wasSliding = d.sliding;
      d.active = false;
      d.sliding = false;
      setIsSliding(false);

      if (wasSliding) {
        suppressTapUntilRef.current = performance.now() + 220;
        const barW = barWidthRef.current;
        const logSpan = Math.log(safeMax / safeMin);
        const dx = e.clientX - d.startX;
        const next = clampZoom(d.startZoom * Math.exp((dx / (barW * 0.92)) * logSpan), safeMin, safeMax);
        applyLiveDomZoom(next);
        setCommittedZoom(next);
        onZoomChange(next, false);
        revealBadgeTemporarily();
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
  }, [applyLiveDomZoom, onZoomChange, revealBadgeTemporarily, safeMax, safeMin, visibleShortcuts]);

  const currentZoom = clampZoom(committedZoom, safeMin, safeMax);

  const progressRatio = useMemo(() => {
    const span = Math.log(safeMax / safeMin);
    if (span <= 0) return 0;
    return clampZoom(Math.log(currentZoom / safeMin) / span, 0, 1);
  }, [currentZoom, safeMax, safeMin]);

  const activeExpanded = isSliding || isPinching || showHudBadge;

  // Pick closest preset to highlight when resting
  const closestShortcut = useMemo(() => {
    return pickClosestShortcut(currentZoom, visibleShortcuts);
  }, [currentZoom, visibleShortcuts]);

  return (
    <div className="relative flex flex-col items-center select-none">
      {/* Floating Live Magnification Badge + Precision Scale while Sliding / Pinching */}
      <div
        aria-hidden={!activeExpanded}
        className={`pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          activeExpanded ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-1.5 scale-95'
        }`}
      >
        <div
          ref={badgeTextRef}
          className="px-2.5 py-0.5 rounded-full bg-black/85 backdrop-blur-md border border-[#facc15]/40 text-[11px] font-mono font-semibold text-[#facc15] tabular-nums shadow-lg whitespace-nowrap"
        >
          {currentZoom.toFixed(1)}×{hwZoomSupported ? ' · OPT' : ''}
        </div>
        <div className="relative w-32 h-2 flex items-center justify-between px-1">
          {Array.from({ length: RULER_TICKS }, (_, idx) => {
            const major = idx % 6 === 0;
            return (
              <span
                key={idx}
                className={`w-[1px] rounded-full ${
                  major ? 'h-2 bg-white/65' : 'h-1 bg-white/25'
                }`}
              />
            );
          })}
          <span
            ref={needleRef}
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-1.5 h-3 rounded-full bg-[#facc15]"
            style={{ left: `${4 + progressRatio * 92}%` }}
          />
        </div>
      </div>

      {/* Main Sliding Zoom Pill (Touch Slide + Desktop Mouse Drag + Tap Presets) */}
      <div
        ref={barRef}
        role="slider"
        aria-label="Camera Zoom Control"
        aria-valuemin={safeMin}
        aria-valuemax={safeMax}
        aria-valuenow={Number(currentZoom.toFixed(2))}
        aria-valuetext={`${currentZoom.toFixed(1)}x`}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          barWidthRef.current = Math.max(160, barRef.current?.clientWidth || 220);
          const curZ = latestZoomRef.current;
          dragRef.current = {
            active: true,
            sliding: false,
            startX: e.clientX,
            startZoom: curZ,
            lastStopTick: curZ,
          };
        }}
        onWheel={(e) => {
          e.stopPropagation();
          const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : -e.deltaY;
          const stepFactor = Math.exp(delta * 0.0018);
          const next = clampZoom(latestZoomRef.current * stepFactor, safeMin, safeMax);
          revealBadgeTemporarily();
          applyLiveDomZoom(next);
          setCommittedZoom(next);
          onZoomChange(next, false);
        }}
        className={`relative flex items-center gap-0.5 px-2 py-1 min-h-[34px] rounded-full backdrop-blur-md border transition-colors touch-none ${
          isSliding || isPinching
            ? 'bg-black/80 border-[#facc15]/45 cursor-grabbing'
            : 'bg-black/60 border-white/10 hover:border-white/20 cursor-grab'
        }`}
        title="Slide horizontally to zoom or tap a preset"
      >
        {visibleShortcuts.map((z) => {
          const isExact = Math.abs(currentZoom - z) < 0.09;
          const isClosest = z === closestShortcut;
          const label = isClosest && !isExact ? formatZoomReadout(currentZoom) : `${z}×`;
          return (
            <button
              key={z}
              ref={(el) => {
                chipRefs.current[z] = el;
              }}
              type="button"
              onClick={() => {
                if (performance.now() < suppressTapUntilRef.current) return;
                animateToPreset(z);
              }}
              className={`h-6 min-w-[32px] px-1.5 rounded-full text-[11px] font-mono tabular-nums transition-all duration-150 cursor-pointer whitespace-nowrap ${
                isExact || isClosest
                  ? 'text-[#facc15] font-semibold bg-white/14 scale-[1.03]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          );
        })}
        {hwZoomSupported && (
          <span className="text-[9px] font-mono text-zinc-400 pl-1 pr-0.5 pointer-events-none">OPT</span>
        )}
      </div>
    </div>
  );
});

ZoomControlBar.displayName = 'ZoomControlBar';
