import React, { useCallback, useEffect, useRef, useState } from 'react';

interface SwipeBottomSheetProps {
  open: boolean;
  ariaLabel: string;
  maxWidthClass?: string;
  maxHeightClass?: string;
  onClose: () => void;
  children: (scrollRef: React.RefObject<HTMLDivElement | null>) => React.ReactNode;
}

export const SwipeBottomSheet: React.FC<SwipeBottomSheetProps> = ({
  open,
  ariaLabel,
  maxWidthClass = 'md:w-[540px] lg:w-[600px]',
  maxHeightClass = 'max-h-[56dvh]',
  onClose,
  children,
}) => {
  const sheetRef = useRef<HTMLElement | null>(null);
  const scrimRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const [mounted, setMounted] = useState(false);

  const dragState = useRef<{
    active: boolean;
    locked: boolean;
    fromHandle: boolean;
    startX: number;
    startY: number;
    currentY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    pointerId: number | null;
  }>({
    active: false,
    locked: false,
    fromHandle: false,
    startX: 0,
    startY: 0,
    currentY: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
    pointerId: null,
  });

  useEffect(() => {
    if (open) {
      setMounted(false);
      const id = requestAnimationFrame(() => setMounted(true));
      return () => cancelAnimationFrame(id);
    } else {
      setMounted(false);
    }
  }, [open]);

  const dismissAnimated = useCallback(() => {
    const el = sheetRef.current;
    const scrim = scrimRef.current;
    if (el) {
      el.style.transition = 'transform 180ms cubic-bezier(0.32, 0.72, 0, 1)';
      el.style.transform = 'translate3d(0, 100%, 0)';
    }
    if (scrim) {
      scrim.style.transition = 'opacity 180ms ease';
      scrim.style.opacity = '0';
    }
    setTimeout(() => {
      onClose();
    }, 175);
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissAnimated();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, dismissAnimated]);

  useEffect(() => {
    if (!open) return;

    const handleMove = (e: PointerEvent) => {
      const ds = dragState.current;
      if (!ds.active) return;

      const dx = e.clientX - ds.startX;
      const dy = e.clientY - ds.startY;

      if (!ds.locked) {
        if (Math.abs(dx) > 7 && Math.abs(dx) > Math.abs(dy)) {
          // Horizontal gesture (e.g., slider or horizontal filter strip): cancel vertical sheet drag
          ds.active = false;
          return;
        }
        const canDragBody = !scrollRef.current || scrollRef.current.scrollTop <= 1;
        if (dy > 6 && Math.abs(dy) > Math.abs(dx) * 1.15 && (ds.fromHandle || canDragBody)) {
          ds.locked = true;
          if (sheetRef.current) sheetRef.current.style.transition = 'none';
          if (scrimRef.current) scrimRef.current.style.transition = 'none';
        } else if (dy < -8 && !ds.fromHandle) {
          ds.active = false;
          return;
        }
      }

      if (ds.locked) {
        const now = performance.now();
        const dt = Math.max(1, now - ds.lastTime);
        const clampedY = dy < 0 ? dy * 0.16 : dy;
        ds.velocityY = (clampedY - ds.currentY) / dt;
        ds.currentY = clampedY;
        ds.lastY = e.clientY;
        ds.lastTime = now;

        if (sheetRef.current) {
          sheetRef.current.style.transform = `translate3d(0, ${clampedY}px, 0)`;
        }
        if (scrimRef.current) {
          const progress = Math.max(0, 1 - Math.max(0, clampedY) / 280);
          scrimRef.current.style.opacity = String(progress);
        }
      }
    };

    const handleUp = () => {
      const ds = dragState.current;
      if (!ds.active) return;
      ds.active = false;

      if (!ds.locked) return;
      ds.locked = false;

      const shouldDismiss = ds.currentY > 88 || (ds.currentY > 28 && ds.velocityY > 0.4);
      if (shouldDismiss) {
        dismissAnimated();
      } else {
        if (sheetRef.current) {
          sheetRef.current.style.transition = 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)';
          sheetRef.current.style.transform = 'translate3d(0, 0, 0)';
        }
        if (scrimRef.current) {
          scrimRef.current.style.transition = 'opacity 200ms ease';
          scrimRef.current.style.opacity = '1';
        }
      }
      ds.currentY = 0;
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [open, dismissAnimated]);

  if (!open) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'OPTION' || tag === 'TEXTAREA') return;
    if (target.closest('[data-no-sheet-drag]')) return;

    const fromHandle = Boolean(target.closest('[data-sheet-drag]'));
    dragState.current = {
      active: true,
      locked: false,
      fromHandle,
      startX: e.clientX,
      startY: e.clientY,
      currentY: 0,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocityY: 0,
      pointerId: e.pointerId,
    };
  };

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center pointer-events-none">
      {/* Subtle dark translucent backdrop allowing camera visibility above/around */}
      <div
        ref={scrimRef}
        onClick={dismissAnimated}
        className={`fixed inset-0 bg-black/35 pointer-events-auto transition-opacity duration-200 ${
          mounted ? 'opacity-100' : 'opacity-0'
        }`}
        aria-hidden="true"
      />

      <aside
        ref={sheetRef}
        aria-label={ariaLabel}
        onPointerDown={handlePointerDown}
        className={`relative z-10 w-full ${maxWidthClass} ${maxHeightClass} rounded-t-2xl bg-[#111110]/96 border-t md:border-x border-white/10 flex flex-col overflow-hidden pointer-events-auto will-change-transform transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          mounted ? 'translate-y-0' : 'translate-y-full'
        }`}
      >
        {/* Subtle native iOS drag indicator */}
        <div
          data-sheet-drag
          className="flex items-center justify-center pt-2.5 pb-1 shrink-0 cursor-grab active:cursor-grabbing touch-none"
        >
          <span className="w-9 h-1 rounded-full bg-white/25" />
        </div>

        {children(scrollRef)}
      </aside>
    </div>
  );
};
