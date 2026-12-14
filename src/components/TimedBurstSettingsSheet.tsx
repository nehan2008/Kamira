import React, { useEffect, useState } from 'react';
import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { SwipeBottomSheet } from './SwipeBottomSheet';
import {
  clampTimedBurstFrameCount,
  clampTimedBurstInterval,
  createDefaultTimedBurstConfig,
  estimateCaptureDurationSec,
  estimateVideoDurationSec,
  formatHumanDuration,
  TIMED_BURST_FPS_PRESETS,
  TIMED_BURST_FRAME_PRESETS,
  TIMED_BURST_INTERVAL_PRESETS,
  TIMED_BURST_MAX_FRAMES,
  TIMED_BURST_MAX_INTERVAL_SEC,
  TIMED_BURST_MIN_FRAMES,
  TIMED_BURST_MIN_INTERVAL_SEC,
  TimedBurstConfig,
  TimedBurstFlashBehavior,
  TimedBurstFps,
} from '../engine/timedBurstStorage';

interface TimedBurstSettingsSheetProps {
  open: boolean;
  config: TimedBurstConfig;
  disabled?: boolean;
  wakeLockSupported: boolean;
  outputResolutionLabel: string;
  onChangeConfig: (next: TimedBurstConfig) => void;
  onClose: () => void;
}

export const TimedBurstSettingsSheet: React.FC<TimedBurstSettingsSheetProps> = ({
  open,
  config,
  disabled = false,
  wakeLockSupported,
  outputResolutionLabel,
  onChangeConfig,
  onClose,
}) => {
  const [draft, setDraft] = useState<TimedBurstConfig>(config);
  const [intervalInput, setIntervalInput] = useState<string>(String(config.intervalSec));
  const [framesInput, setFramesInput] = useState<string>(String(config.frameCount));

  useEffect(() => {
    if (open) {
      setDraft(config);
      setIntervalInput(String(config.intervalSec));
      setFramesInput(String(config.frameCount));
    }
  }, [open, config]);

  const commitDraft = (next: TimedBurstConfig) => {
    setDraft(next);
    if (!disabled) {
      onChangeConfig(next);
    }
  };

  const handleIntervalChange = (val: number) => {
    if (disabled) return;
    const clamped = clampTimedBurstInterval(val, draft.intervalSec);
    setIntervalInput(String(clamped));
    commitDraft({ ...draft, intervalSec: clamped });
  };

  const handleFrameCountChange = (val: number) => {
    if (disabled) return;
    const clamped = clampTimedBurstFrameCount(val, draft.frameCount);
    setFramesInput(String(clamped));
    commitDraft({ ...draft, unlimited: false, frameCount: clamped });
  };

  const handleToggleUnlimited = () => {
    if (disabled) return;
    commitDraft({ ...draft, unlimited: !draft.unlimited });
  };

  const handleSelectFps = (fps: TimedBurstFps) => {
    if (disabled) return;
    commitDraft({ ...draft, playbackFps: fps });
  };

  const handleReset = () => {
    if (disabled) return;
    const def = createDefaultTimedBurstConfig();
    setIntervalInput(String(def.intervalSec));
    setFramesInput(String(def.frameCount));
    commitDraft(def);
  };

  const handleDone = () => {
    if (!disabled) {
      const sanitized: TimedBurstConfig = {
        ...draft,
        intervalSec: clampTimedBurstInterval(intervalInput, draft.intervalSec),
        frameCount: clampTimedBurstFrameCount(framesInput, draft.frameCount),
      };
      onChangeConfig(sanitized);
    }
    onClose();
  };

  const estCaptureSec = estimateCaptureDurationSec(draft);
  const estVideoSec = estimateVideoDurationSec(draft);

  return (
    <SwipeBottomSheet
      open={open}
      ariaLabel="Timed Burst Settings"
      maxHeightClass="max-h-[76dvh]"
      onClose={handleDone}
    >
      {(scrollRef) => (
        <div className="flex flex-col min-h-0 flex-1">
          {/* Header */}
          <div data-sheet-drag className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 shrink-0 cursor-grab active:cursor-grabbing">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#facc15]" />
              <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-white">
                Timed Burst Settings
              </h2>
            </div>
            <button
              type="button"
              onClick={handleDone}
              className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
              aria-label="Close Timed Burst Settings"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {disabled && (
            <div className="mx-4 mt-3 px-3 py-2 rounded-lg border border-[#facc15]/30 bg-[#facc15]/10 text-[11px] text-[#facc15]">
              Active session in progress — settings are locked until capture stops or finishes.
            </div>
          )}

          {/* Scrollable Body */}
          <div ref={scrollRef} className="overflow-y-auto px-4 py-3 flex flex-col gap-4 min-h-0">
            {/* Estimated Duration Readout */}
            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 flex items-center justify-between gap-4">
              <div className="flex flex-col">
                <span className="text-[10px] uppercase tracking-[0.1em] text-zinc-400">Capture Time</span>
                <span className="text-sm font-mono font-semibold text-white tabular-nums">
                  {estCaptureSec === null ? 'Unlimited' : formatHumanDuration(estCaptureSec)}
                </span>
              </div>
              <div className="h-6 w-px bg-white/10" aria-hidden="true" />
              <div className="flex flex-col text-right">
                <span className="text-[10px] uppercase tracking-[0.1em] text-zinc-400">
                  Final Video @ {draft.playbackFps} FPS
                </span>
                <span className="text-sm font-mono font-semibold text-[#facc15] tabular-nums">
                  {estVideoSec === null ? 'Runs until stopped' : formatHumanDuration(estVideoSec)}
                </span>
              </div>
            </div>

            {/* Capture Interval */}
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="tb-interval-input" className="text-xs font-medium text-zinc-200">
                  Capture Interval ({TIMED_BURST_MIN_INTERVAL_SEC}–{TIMED_BURST_MAX_INTERVAL_SEC}s)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="tb-interval-input"
                    type="number"
                    min={TIMED_BURST_MIN_INTERVAL_SEC}
                    max={TIMED_BURST_MAX_INTERVAL_SEC}
                    disabled={disabled}
                    value={intervalInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setIntervalInput(raw);
                      const parsed = Number(raw);
                      if (Number.isFinite(parsed) && parsed >= TIMED_BURST_MIN_INTERVAL_SEC && parsed <= TIMED_BURST_MAX_INTERVAL_SEC) {
                        commitDraft({ ...draft, intervalSec: Math.round(parsed) });
                      }
                    }}
                    onBlur={() => handleIntervalChange(Number(intervalInput))}
                    className="w-16 h-9 rounded-lg bg-black border border-white/15 px-2 text-right font-mono text-xs text-white tabular-nums focus:outline-none focus:border-[#facc15] disabled:opacity-50"
                  />
                  <span className="text-xs font-mono text-zinc-400">sec</span>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {TIMED_BURST_INTERVAL_PRESETS.map((sec) => {
                  const active = draft.intervalSec === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleIntervalChange(sec)}
                      className={`h-11 rounded-lg text-xs font-mono transition-colors cursor-pointer disabled:opacity-50 tabular-nums ${
                        active
                          ? 'bg-[#facc15] text-black font-semibold'
                          : 'bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                      }`}
                    >
                      {sec}s
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Frame Count */}
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="tb-frames-input" className="text-xs font-medium text-zinc-200">
                  Number of Frames ({TIMED_BURST_MIN_FRAMES}–{TIMED_BURST_MAX_FRAMES})
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="tb-frames-input"
                    type="number"
                    min={TIMED_BURST_MIN_FRAMES}
                    max={TIMED_BURST_MAX_FRAMES}
                    disabled={disabled}
                    value={framesInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setFramesInput(raw);
                      const parsed = Number(raw);
                      if (Number.isFinite(parsed) && parsed >= TIMED_BURST_MIN_FRAMES && parsed <= TIMED_BURST_MAX_FRAMES) {
                        commitDraft({ ...draft, unlimited: false, frameCount: Math.round(parsed) });
                      }
                    }}
                    onBlur={() => {
                      if (!draft.unlimited) handleFrameCountChange(Number(framesInput));
                    }}
                    className={`w-18 h-9 rounded-lg bg-black border border-white/15 px-2 text-right font-mono text-xs tabular-nums focus:outline-none focus:border-[#facc15] disabled:opacity-50 ${
                      draft.unlimited ? 'text-zinc-500' : 'text-white'
                    }`}
                  />
                  <span className="text-xs font-mono text-zinc-400">frames</span>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {TIMED_BURST_FRAME_PRESETS.map((count) => {
                  const active = !draft.unlimited && draft.frameCount === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleFrameCountChange(count)}
                      className={`h-11 rounded-lg text-xs font-mono transition-colors cursor-pointer disabled:opacity-50 tabular-nums ${
                        active
                          ? 'bg-[#facc15] text-black font-semibold'
                          : 'bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                      }`}
                    >
                      {count}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={handleToggleUnlimited}
                  className={`h-11 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                    draft.unlimited
                      ? 'bg-[#facc15] text-black font-semibold'
                      : 'bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                  }`}
                >
                  Unlimited
                </button>
              </div>
            </section>

            {/* Video Playback FPS */}
            <section className="flex flex-col gap-2">
              <span className="text-xs font-medium text-zinc-200">Video Playback Frame Rate</span>
              <div className="grid grid-cols-5 gap-1.5">
                {TIMED_BURST_FPS_PRESETS.map((fps) => {
                  const active = draft.playbackFps === fps;
                  return (
                    <button
                      key={fps}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleSelectFps(fps)}
                      className={`h-11 rounded-lg text-xs font-mono transition-colors cursor-pointer disabled:opacity-50 tabular-nums ${
                        active
                          ? 'bg-[#facc15] text-black font-semibold'
                          : 'bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]'
                      }`}
                    >
                      {fps} FPS
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Hardware & Capture Behaviour */}
            <section className="flex flex-col divide-y divide-white/8 rounded-xl border border-white/10 bg-white/[0.02]">
              {wakeLockSupported && (
                <label className="flex items-center justify-between px-3.5 py-2.5 cursor-pointer min-h-[44px]">
                  <span className="text-xs text-zinc-200">Keep screen awake during capture</span>
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={draft.keepScreenAwake}
                    onChange={(e) => commitDraft({ ...draft, keepScreenAwake: e.target.checked })}
                    className="w-4 h-4 accent-[#facc15] cursor-pointer"
                  />
                </label>
              )}

              <label className="flex items-center justify-between px-3.5 py-2.5 cursor-pointer min-h-[44px]">
                <span className="text-xs text-zinc-200">Capture shutter sound</span>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={draft.captureSound}
                  onChange={(e) => commitDraft({ ...draft, captureSound: e.target.checked })}
                  className="w-4 h-4 accent-[#facc15] cursor-pointer"
                />
              </label>

              <div className="flex items-center justify-between px-3.5 py-2 min-h-[44px] gap-2">
                <span className="text-xs text-zinc-200">Burst Flash</span>
                <div className="flex items-center gap-1">
                  {(['off', 'auto', 'on'] as TimedBurstFlashBehavior[]).map((fb) => (
                    <button
                      key={fb}
                      type="button"
                      disabled={disabled}
                      onClick={() => commitDraft({ ...draft, flashBehavior: fb })}
                      className={`h-8 px-2.5 rounded-md text-[11px] font-mono uppercase cursor-pointer disabled:opacity-50 ${
                        draft.flashBehavior === fb
                          ? 'bg-[#facc15] text-black font-semibold'
                          : 'bg-white/[0.06] text-zinc-300 hover:text-white'
                      }`}
                    >
                      {fb}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between px-3.5 py-2.5 min-h-[40px] gap-2">
                <span className="text-xs text-zinc-400">Output Resolution</span>
                <span className="text-xs font-mono text-zinc-200 tabular-nums">{outputResolutionLabel}</span>
              </div>
            </section>
          </div>

          {/* Footer Actions */}
          <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between gap-3 shrink-0 bg-[#111110]">
            <button
              type="button"
              disabled={disabled}
              onClick={handleReset}
              className="h-11 px-3.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] text-xs font-medium text-zinc-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset to Defaults</span>
            </button>
            <button
              type="button"
              onClick={handleDone}
              className="h-11 px-6 rounded-xl bg-[#facc15] hover:bg-yellow-300 text-black text-xs font-semibold uppercase tracking-[0.08em] cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </SwipeBottomSheet>
  );
};
