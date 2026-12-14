import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FILTER_CATALOG,
  FILTER_CATEGORIES,
  FilterCategory,
  FilterDefinition,
} from '../types/camera';

interface FilterCarouselProps {
  open: boolean;
  mode: string;
  onSelectMode: (modeId: string) => void;
  onClose: () => void;
}

interface FilterThumbTileProps {
  filter: FilterDefinition;
  active: boolean;
  onSelect: (modeId: string) => void;
}

const FilterThumbTile = React.memo<FilterThumbTileProps>(({ filter, active, onSelect }) => {
  return (
    <button
      data-filter-id={filter.id}
      type="button"
      onClick={() => onSelect(filter.id)}
      aria-pressed={active}
      className="flex flex-col items-center gap-1.5 shrink-0 snap-center cursor-pointer group"
    >
      <div
        className={`w-[66px] h-[66px] sm:w-[72px] sm:h-[72px] rounded-[4px] overflow-hidden bg-[#171715] transition-all duration-150 ${
          active
            ? 'ring-2 ring-[#facc15] ring-offset-1 ring-offset-black'
            : 'ring-1 ring-white/15 group-hover:ring-white/40'
        }`}
      >
        <img
          src={`/filter-thumbs/${filter.id}.jpg`}
          alt={filter.label}
          width={116}
          height={116}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="w-full h-full object-cover block select-none"
        />
      </div>
      <span
        className={`text-[10px] sm:text-[11px] leading-tight max-w-[76px] truncate whitespace-nowrap transition-colors ${
          active ? 'text-[#facc15] font-semibold' : 'text-zinc-300 group-hover:text-white'
        }`}
      >
        {filter.label}
      </span>
    </button>
  );
});

FilterThumbTile.displayName = 'FilterThumbTile';

export const FilterCarousel: React.FC<FilterCarouselProps> = React.memo(({
  open,
  mode,
  onSelectMode,
  onClose,
}) => {
  const [category, setCategory] = useState<FilterCategory>('all');
  const [mounted, setMounted] = useState(false);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);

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

  // Center active filter into view when tray opens or category changes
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

  if (!open) return null;

  return (
    <section
      ref={panelRef}
      aria-label="Filter Selector"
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

      {/* Lightweight Static Pre-Rendered Filter Thumbnails */}
      <div
        ref={stripRef}
        data-horizontal-scroll
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && stripRef.current) {
            stripRef.current.scrollLeft += e.deltaY;
          }
        }}
        className="flex items-start gap-2.5 px-3 overflow-x-auto no-scrollbar snap-x"
      >
        {visibleFilters.map((f) => (
          <FilterThumbTile
            key={f.id}
            filter={f}
            active={mode === f.id}
            onSelect={onSelectMode}
          />
        ))}
      </div>
    </section>
  );
});

FilterCarousel.displayName = 'FilterCarousel';
