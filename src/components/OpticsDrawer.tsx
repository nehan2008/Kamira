import React, { useState } from 'react';
import { Lock, RotateCcw, Unlock, Wand2 } from 'lucide-react';
import {
  ASPECT_RATIOS,
  CameraExposureCapabilities,
  LongExposureBlendMode,
  ProState,
  QuickFocusMode,
  SHUTTER_SPEEDS,
  ShutterSpeedId,
  ViewfinderStyle,
} from '../types/camera';
import {
  findShutterOption,
  formatEvValue,
  getEffectiveEvRange,
  resolveExposurePlan,
} from '../engine/longExposure';
import { FlashMode } from './CameraTopBar';
import { SwipeBottomSheet } from './SwipeBottomSheet';

interface OpticsDrawerProps {
  open: boolean;
  pro: ProState;
  cameraActive: boolean;
  cameraEv: number;
  aeLocked: boolean;
  exposureStatus: {
    error: string | null;
    hardwareAppliedEv: number | null;
    hardwareMode: string | null;
  };
  flashMode: FlashMode;
  hdrEnabled: boolean;
  leActive: boolean;
  exposureCaps: CameraExposureCapabilities;
  onClose: () => void;
  onResetPro: () => void;
  onUpdatePro: (updater: (prev: ProState) => ProState) => void;
  onChangeCameraEv: (ev: number) => void;
  onResetCameraEv: () => void;
  onToggleAeLock: () => void;
  onChangeIso: (iso: number) => void;
  onSetZoom: (z: number) => void;
  onSelectShutterSpeed: (speedId: ShutterSpeedId) => void;
  onStartLongExp: () => void;
  onCancelLongExp: () => void;
  onClearLightTrails: () => void;
  onAutoCalibrate: () => void;
  onCycleFlash: () => void;
  onToggleHdr: () => void;
  onChangeCinemaFpsAndAngle?: (fps: 24 | 25 | 30 | 60, shutterAngle: 90 | 180 | 270 | 360) => void;
}

const VF_OPTIONS: { id: ViewfinderStyle; label: string }[] = [
  { id: 'slr_split', label: 'SLR Split' },
  { id: 'rangefinder', label: 'Rangefinder' },
  { id: 'super8', label: 'Super 8' },
  { id: 'medium_6x6', label: '6×6' },
  { id: 'clean', label: 'Clean' },
];

const FOCUS_OPTIONS: { id: QuickFocusMode; label: string }[] = [
  { id: 'sharp', label: 'Sharp' },
  { id: 'portrait', label: 'f/1.4' },
  { id: 'soft', label: 'Soft' },
  { id: 'tilt', label: 'Tilt' },
];

const Slider: React.FC<{
  label: string;
  display: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}> = ({ label, display, min, max, step, value, onChange }) => (
  <div className="flex flex-col gap-1">
    <div className="flex items-center justify-between text-xs text-zinc-300">
      <span>{label}</span>
      <span className="font-mono text-[11px] font-medium text-white tabular-nums">{display}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="analog-slider"
    />
  </div>
);

const SectionToggle: React.FC<{
  title: string;
  active: boolean;
  onToggle: () => void;
  activeLabel?: string;
  inactiveLabel?: string;
  children?: React.ReactNode;
}> = ({ title, active, onToggle, activeLabel = 'On', inactiveLabel = 'Off', children }) => (
  <div className="pt-3 border-t border-white/8 first:pt-0 first:border-t-0 flex flex-col gap-2.5">
    <div className="flex items-center justify-between">
      <span className="text-xs font-medium text-white">{title}</span>
      <button
        type="button"
        onClick={onToggle}
        className={`text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
          active ? 'text-[#facc15] bg-[#facc15]/12' : 'text-zinc-400 hover:text-zinc-200 bg-white/6'
        }`}
      >
        {active ? activeLabel : inactiveLabel}
      </button>
    </div>
    {children}
  </div>
);

export const OpticsDrawer: React.FC<OpticsDrawerProps> = ({
  open,
  pro,
  cameraActive,
  cameraEv,
  aeLocked,
  exposureStatus,
  flashMode,
  hdrEnabled,
  leActive,
  exposureCaps,
  onClose,
  onResetPro,
  onUpdatePro,
  onChangeCameraEv,
  onResetCameraEv,
  onToggleAeLock,
  onChangeIso,
  onSetZoom,
  onSelectShutterSpeed,
  onStartLongExp,
  onCancelLongExp,
  onClearLightTrails,
  onAutoCalibrate,
  onCycleFlash,
  onToggleHdr,
  onChangeCinemaFpsAndAngle,
}) => {
  const [tab, setTab] = useState<'lens' | 'framing' | 'creative' | 'overlays' | 'capture'>('lens');
  const activeShutterOpt = findShutterOption(pro.longExposure.duration);
  const shutterPlan = resolveExposurePlan(activeShutterOpt, exposureCaps);
  const evRange = getEffectiveEvRange(exposureCaps);
  const zeroPct =
    evRange.supported && evRange.max > evRange.min
      ? ((0 - evRange.min) / (evRange.max - evRange.min)) * 100
      : 50;

  return (
    <SwipeBottomSheet open={open} ariaLabel="Optics and Framing Controls" onClose={onClose}>
      {(scrollRef) => (
        <>
          {/* Header */}
          <div data-sheet-drag className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 shrink-0 cursor-grab active:cursor-grabbing">
            <span className="text-xs font-semibold tracking-[0.14em] uppercase text-white">Optics</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onAutoCalibrate}
                className="px-2 py-1 text-[11px] font-medium text-[#facc15] hover:text-yellow-300 flex items-center gap-1 cursor-pointer"
                title="Auto-calibrate subject focus"
              >
                <Wand2 className="w-3 h-3" />
                <span>Auto</span>
              </button>
              <button
                type="button"
                onClick={onResetPro}
                className="px-2 py-1 text-[11px] font-medium text-zinc-400 hover:text-white transition-colors cursor-pointer"
              >
                Reset
              </button>
            </div>
          </div>

          {/* Underlined Minimal Tab Strip */}
          <div className="grid grid-cols-5 border-b border-white/10 shrink-0 px-2">
            {(['lens', 'framing', 'creative', 'overlays', 'capture'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`h-9 text-[11px] font-medium capitalize transition-colors cursor-pointer relative whitespace-nowrap ${
                  tab === t ? 'text-[#facc15]' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t}
                {tab === t && <span className="absolute inset-x-1.5 bottom-0 h-[1.5px] bg-[#facc15]" />}
              </button>
            ))}
          </div>

          <div ref={scrollRef} className="flex-1 overflow-y-auto darkroom-scroll p-4 flex flex-col gap-3.5">
        {tab === 'lens' && (
          <>
            <Slider
              label="Zoom Magnification"
              display={`${pro.zoom.toFixed(2)}×`}
              min={1}
              max={8}
              step={0.05}
              value={pro.zoom}
              onChange={onSetZoom}
            />

            <div className="pt-3 border-t border-white/8 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-200">Exposure Compensation (EV)</span>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                      Math.abs(cameraEv) >= 0.05 ? 'text-[#facc15]' : 'text-white'
                    }`}
                  >
                    {evRange.supported ? formatEvValue(cameraEv) : 'N/A'}
                  </span>
                  {(Math.abs(cameraEv) >= 0.05 ||
                    aeLocked ||
                    pro.longExposure.duration !== 'auto' ||
                    exposureStatus.hardwareMode === 'manual') && (
                    <button
                      type="button"
                      onClick={onResetCameraEv}
                      className="h-6 px-1.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-mono text-zinc-200 flex items-center gap-1 cursor-pointer"
                      title="Restore Normal Auto Exposure (0.0 EV)"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      <span>Auto</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!cameraActive || !exposureCaps.exposureLockSupported}
                    onClick={onToggleAeLock}
                    className={`h-6 px-2 rounded text-[10px] font-mono font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      aeLocked
                        ? 'bg-[#facc15] text-black'
                        : 'bg-white/10 hover:bg-white/15 text-zinc-200'
                    }`}
                    title={
                      !cameraActive
                        ? 'Camera feed required to lock auto-exposure'
                        : exposureCaps.exposureLockSupported
                        ? aeLocked
                          ? 'Return to continuous Auto Exposure'
                          : 'Lock current Auto Exposure (AE-L)'
                        : 'Exposure Lock unsupported by this camera/browser'
                    }
                  >
                    {aeLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                    <span>{aeLocked ? 'AE-L' : 'AE'}</span>
                  </button>
                </div>
              </div>

              {evRange.supported ? (
                <>
                  <div className="relative pt-1 pb-2">
                    <div
                      className="absolute top-1/2 -translate-y-1/2 w-[2px] h-3 bg-white/45 pointer-events-none rounded-full"
                      style={{ left: `${Math.max(2, Math.min(98, zeroPct))}%` }}
                      aria-hidden="true"
                    />
                    <input
                      type="range"
                      min={evRange.min}
                      max={evRange.max}
                      step={evRange.step}
                      value={Math.max(evRange.min, Math.min(evRange.max, cameraEv))}
                      onChange={(e) => onChangeCameraEv(parseFloat(e.target.value))}
                      className="analog-slider relative z-10 w-full"
                      aria-label="Camera Hardware Exposure Compensation"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500 tabular-nums -mt-1.5">
                    <span>{evRange.min.toFixed(1)} EV</span>
                    <button
                      type="button"
                      onClick={onResetCameraEv}
                      className="text-zinc-300 hover:text-[#facc15] cursor-pointer"
                    >
                      0.0 EV
                    </button>
                    <span>+{evRange.max.toFixed(1)} EV</span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                    <span>
                      {aeLocked
                        ? `AE Locked${exposureStatus.hardwareMode ? ` (${exposureStatus.hardwareMode})` : ''}`
                        : `Auto Exposure + HW EV (step ${evRange.step.toFixed(2)})`}
                    </span>
                    {exposureStatus.hardwareAppliedEv !== null && (
                      <span className="text-emerald-400 tabular-nums">
                        HW {formatEvValue(exposureStatus.hardwareAppliedEv)}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-[11px] text-zinc-400">
                  {cameraActive
                    ? 'Hardware EV compensation is not exposed by this camera or browser.'
                    : 'Camera feed inactive — hardware EV compensation unavailable.'}
                </div>
              )}

              {exposureStatus.error && (
                <div className="text-[10px] font-mono text-[#fca5a5]">{exposureStatus.error}</div>
              )}
            </div>

            {/* Focus Mode & ISO */}
            <div className="pt-3 border-t border-white/8 flex flex-col gap-2">
              <span className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">Focus Depth</span>
              <div className="grid grid-cols-4 gap-1.5">
                {FOCUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdatePro((p) => ({ ...p, focusMode: opt.id }))}
                    className={`h-8 rounded-md text-xs font-medium cursor-pointer ${
                      pro.focusMode === opt.id ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-white/8 flex flex-col gap-2">
              <Slider
                label="ISO Speed"
                display={`ISO ${Math.round(pro.isoGrain)}`}
                min={100}
                max={3200}
                step={25}
                value={pro.isoGrain}
                onChange={onChangeIso}
              />
              <div className="grid grid-cols-6 gap-1">
                {[100, 200, 400, 800, 1600, 3200].map((iso) => (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => onChangeIso(iso)}
                    className={`h-7 rounded-md text-[11px] font-mono font-medium cursor-pointer ${
                      Math.abs(pro.isoGrain - iso) < 15 ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {iso}
                  </button>
                ))}
              </div>
            </div>

            <SectionToggle
              title="Portrait Background Blur"
              active={pro.portraitBlur.on}
              onToggle={() =>
                onUpdatePro((p) => {
                  const nextOn = !p.portraitBlur.on;
                  return {
                    ...p,
                    portraitBlur: { ...p.portraitBlur, on: nextOn },
                    ...(nextOn ? { focusStack: false } : {}),
                  };
                })
              }
            >
              {pro.portraitBlur.on && (
                <>
                  <Slider label="Blur Strength" display={`${pro.portraitBlur.blur}%`} min={10} max={100} step={1} value={pro.portraitBlur.blur} onChange={(v) => onUpdatePro((p) => ({ ...p, portraitBlur: { ...p.portraitBlur, blur: v } }))} />
                  <Slider label="Focus Zone" display={`${pro.portraitBlur.radius}%`} min={20} max={85} step={1} value={pro.portraitBlur.radius} onChange={(v) => onUpdatePro((p) => ({ ...p, portraitBlur: { ...p.portraitBlur, radius: v } }))} />
                </>
              )}
            </SectionToggle>

            <SectionToggle
              title="Fisheye Distortion"
              active={pro.fisheye.on}
              onToggle={() => onUpdatePro((p) => ({ ...p, fisheye: { ...p.fisheye, on: !p.fisheye.on } }))}
            >
              {pro.fisheye.on && (
                <Slider label="Strength" display={String(pro.fisheye.strength)} min={-100} max={100} step={1} value={pro.fisheye.strength} onChange={(v) => onUpdatePro((p) => ({ ...p, fisheye: { ...p.fisheye, strength: v } }))} />
              )}
            </SectionToggle>

            <SectionToggle
              title="Shaped Aperture Bokeh"
              active={pro.bokeh.on}
              onToggle={() =>
                onUpdatePro((p) => {
                  const nextOn = !p.bokeh.on;
                  return {
                    ...p,
                    bokeh: { ...p.bokeh, on: nextOn },
                    ...(nextOn ? { focusStack: false } : {}),
                  };
                })
              }
            >
              {pro.bokeh.on && (
                <>
                  <select
                    value={pro.bokeh.shape}
                    onChange={(e) => onUpdatePro((p) => ({ ...p, bokeh: { ...p.bokeh, shape: e.target.value } }))}
                    className="h-8 px-2 rounded-md bg-white/6 border border-white/10 text-xs text-white outline-none"
                  >
                    <option value="circle" className="bg-[#141413]">Circular Aperture</option>
                    <option value="hexagon" className="bg-[#141413]">Hexagonal Blade</option>
                    <option value="star" className="bg-[#141413]">5-Point Star</option>
                    <option value="heart" className="bg-[#141413]">Heart Bokeh</option>
                    <option value="diamond" className="bg-[#141413]">Diamond Cut</option>
                    <option value="starburst" className="bg-[#141413]">8-Ray Starburst</option>
                  </select>
                  <Slider label="Intensity" display={String(pro.bokeh.intensity)} min={0} max={100} step={1} value={pro.bokeh.intensity} onChange={(v) => onUpdatePro((p) => ({ ...p, bokeh: { ...p.bokeh, intensity: v } }))} />
                  <Slider label="Size" display={`${pro.bokeh.size}px`} min={6} max={38} step={1} value={pro.bokeh.size} onChange={(v) => onUpdatePro((p) => ({ ...p, bokeh: { ...p.bokeh, size: v } }))} />
                </>
              )}
            </SectionToggle>

            <SectionToggle
              title="Miniature Tilt-Shift"
              active={pro.miniature.on}
              onToggle={() =>
                onUpdatePro((p) => {
                  const nextOn = !p.miniature.on;
                  return {
                    ...p,
                    miniature: { ...p.miniature, on: nextOn },
                    ...(nextOn ? { tiltShift: { ...p.tiltShift, on: false }, focusStack: false } : {}),
                  };
                })
              }
            >
              {pro.miniature.on && (
                <>
                  <Slider label="Strip Position" display={`${pro.miniature.pos}%`} min={10} max={90} step={1} value={pro.miniature.pos} onChange={(v) => onUpdatePro((p) => ({ ...p, miniature: { ...p.miniature, pos: v } }))} />
                  <Slider label="Blur Amount" display={String(pro.miniature.blur)} min={0} max={100} step={1} value={pro.miniature.blur} onChange={(v) => onUpdatePro((p) => ({ ...p, miniature: { ...p.miniature, blur: v } }))} />
                </>
              )}
            </SectionToggle>
          </>
        )}

        {tab === 'framing' && (
          <>
            <div className="flex flex-col gap-2">
              <span className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">Analog Viewfinder</span>
              <div className="grid grid-cols-3 gap-1.5">
                {VF_OPTIONS.map((vf) => (
                  <button
                    key={vf.id}
                    type="button"
                    onClick={() => onUpdatePro((p) => ({ ...p, viewfinderStyle: vf.id }))}
                    className={`h-8 px-2 rounded-md text-xs font-medium cursor-pointer ${
                      pro.viewfinderStyle === vf.id ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {vf.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-white/8 flex flex-col gap-2">
              <span className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">Aspect Ratio</span>
              <div className="grid grid-cols-4 gap-1.5">
                {Object.keys(ASPECT_RATIOS).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => onUpdatePro((p) => ({ ...p, aspectRatio: r }))}
                    className={`h-8 rounded-md text-xs font-mono font-medium cursor-pointer ${
                      pro.aspectRatio === r ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {r === 'native' ? 'Native' : r}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-white/8 flex flex-col gap-2">
              <span className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">Composition &amp; Metering</span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdatePro((p) => ({ ...p, gridThirds: !p.gridThirds }))}
                  className={`h-8 rounded-md text-xs font-medium cursor-pointer ${
                    pro.gridThirds ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                  }`}
                >
                  Rule of Thirds
                </button>
                <button
                  type="button"
                  onClick={() => onUpdatePro((p) => ({ ...p, gridGolden: !p.gridGolden }))}
                  className={`h-8 rounded-md text-xs font-medium cursor-pointer ${
                    pro.gridGolden ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                  }`}
                >
                  Golden Ratio
                </button>
                <button
                  type="button"
                  onClick={() => onUpdatePro((p) => ({ ...p, grid4x4: !p.grid4x4 }))}
                  className={`h-8 rounded-md text-xs font-medium cursor-pointer ${
                    pro.grid4x4 ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                  }`}
                >
                  4×4 Square Grid
                </button>
                <button
                  type="button"
                  onClick={() => onUpdatePro((p) => ({ ...p, multiGrid: !p.multiGrid }))}
                  className={`h-8 rounded-md text-xs font-medium cursor-pointer ${
                    pro.multiGrid ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                  }`}
                >
                  Aspect Frame Guides
                </button>
              </div>
            </div>

            <SectionToggle
              title="IRE False Color (IR Meter)"
              active={pro.falseColor}
              onToggle={() => onUpdatePro((p) => ({ ...p, falseColor: !p.falseColor }))}
            />
          </>
        )}

        {tab === 'creative' && (
          <>
            <SectionToggle
              title="Analog Film Burn"
              active={pro.filmBurn.on}
              onToggle={() => onUpdatePro((p) => ({ ...p, filmBurn: { ...p.filmBurn, on: !p.filmBurn.on } }))}
            >
              {pro.filmBurn.on && (
                <>
                  <select
                    value={pro.filmBurn.style}
                    onChange={(e) => onUpdatePro((p) => ({ ...p, filmBurn: { ...p.filmBurn, style: e.target.value } }))}
                    className="h-8 px-2 rounded-md bg-white/6 border border-white/10 text-xs text-white outline-none"
                  >
                    <option value="orange" className="bg-[#141413]">Warm Orange Edge Burn</option>
                    <option value="red" className="bg-[#141413]">Crimson Sprocket Burn</option>
                    <option value="yellow" className="bg-[#141413]">Golden Streak</option>
                    <option value="white" className="bg-[#141413]">Blown Halation</option>
                    <option value="full" className="bg-[#141413]">Full-Frame Flare</option>
                  </select>
                  <Slider label="Opacity" display={`${pro.filmBurn.opacity}%`} min={10} max={100} step={1} value={pro.filmBurn.opacity} onChange={(v) => onUpdatePro((p) => ({ ...p, filmBurn: { ...p.filmBurn, opacity: v } }))} />
                </>
              )}
            </SectionToggle>

            <SectionToggle
              title="RGB Channel Split"
              active={pro.rgbSplit.on}
              onToggle={() => onUpdatePro((p) => ({ ...p, rgbSplit: { ...p.rgbSplit, on: !p.rgbSplit.on } }))}
            >
              {pro.rgbSplit.on && (
                <>
                  <Slider label="Separation" display={`${pro.rgbSplit.dist}px`} min={1} max={45} step={1} value={pro.rgbSplit.dist} onChange={(v) => onUpdatePro((p) => ({ ...p, rgbSplit: { ...p.rgbSplit, dist: v } }))} />
                  <Slider label="Angle" display={`${pro.rgbSplit.angle}°`} min={0} max={180} step={5} value={pro.rgbSplit.angle} onChange={(v) => onUpdatePro((p) => ({ ...p, rgbSplit: { ...p.rgbSplit, angle: v } }))} />
                </>
              )}
            </SectionToggle>

            <SectionToggle
              title="Kaleidoscope"
              active={pro.kaleidoscope.on}
              onToggle={() => onUpdatePro((p) => ({ ...p, kaleidoscope: { ...p.kaleidoscope, on: !p.kaleidoscope.on } }))}
            >
              {pro.kaleidoscope.on && (
                <Slider label="Segments" display={String(pro.kaleidoscope.segments)} min={4} max={16} step={2} value={pro.kaleidoscope.segments} onChange={(v) => onUpdatePro((p) => ({ ...p, kaleidoscope: { ...p.kaleidoscope, segments: v } }))} />
              )}
            </SectionToggle>

            <SectionToggle
              title="Symmetry Mirror"
              active={pro.mirror.on}
              onToggle={() => onUpdatePro((p) => ({ ...p, mirror: { ...p.mirror, on: !p.mirror.on } }))}
            >
              {pro.mirror.on && (
                <select
                  value={pro.mirror.mode}
                  onChange={(e) => onUpdatePro((p) => ({ ...p, mirror: { ...p.mirror, mode: e.target.value } }))}
                  className="h-8 px-2 rounded-md bg-white/6 border border-white/10 text-xs text-white outline-none"
                >
                  <option value="horizontal" className="bg-[#141413]">Horizontal Mirror</option>
                  <option value="vertical" className="bg-[#141413]">Vertical Mirror</option>
                  <option value="four_way" className="bg-[#141413]">Four-Way Quad</option>
                  <option value="multi_panel" className="bg-[#141413]">Multi-Panel Tile</option>
                </select>
              )}
            </SectionToggle>

            <SectionToggle
              title="Long Shutter & Exposure"
              active={leActive}
              activeLabel={activeShutterOpt.id === 'bulb' ? 'Finish' : 'Cancel'}
              inactiveLabel="Expose"
              onToggle={leActive && activeShutterOpt.id !== 'bulb' ? onCancelLongExp : onStartLongExp}
            >
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="text-zinc-400 truncate">{exposureCaps.photoCapabilitiesSummary}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded shrink-0 ${
                      shutterPlan.method === 'hardware'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : shutterPlan.method === 'computational' || shutterPlan.method === 'hybrid'
                        ? 'bg-[#facc15]/18 text-[#facc15]'
                        : 'bg-white/8 text-zinc-400'
                    }`}
                  >
                    {shutterPlan.badge}
                  </span>
                </div>

                <select
                  value={activeShutterOpt.id}
                  onChange={(e) => onSelectShutterSpeed(e.target.value as ShutterSpeedId)}
                  className="h-8 px-2 rounded-md bg-white/6 border border-white/10 text-xs text-white outline-none"
                >
                  {SHUTTER_SPEEDS.map((s) => (
                    <option key={s.id} value={s.id} className="bg-[#141413]">
                      {s.label} — {s.description}
                    </option>
                  ))}
                </select>

                {shutterPlan.usesComputationalAccumulation && (
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'balanced', label: 'Balanced' },
                        { id: 'motion_blur', label: 'Motion Blur' },
                        { id: 'light_trails', label: 'Light Trails' },
                      ] as { id: LongExposureBlendMode; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          onUpdatePro((p) => ({
                            ...p,
                            longExposure: { ...p.longExposure, blendMode: m.id },
                          }))
                        }
                        className={`h-7 rounded-md text-[10px] font-medium cursor-pointer ${
                          pro.longExposure.blendMode === m.id
                            ? 'bg-[#facc15]/18 text-[#facc15]'
                            : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                )}

                {shutterPlan.usesComputationalAccumulation && (
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-zinc-300">Handheld Frame Alignment</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePro((p) => ({
                          ...p,
                          longExposure: { ...p.longExposure, alignFrames: !p.longExposure.alignFrames },
                        }))
                      }
                      className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                        pro.longExposure.alignFrames
                          ? 'bg-[#facc15]/15 text-[#facc15]'
                          : 'bg-white/6 text-zinc-400'
                      }`}
                    >
                      {pro.longExposure.alignFrames ? 'On' : 'Off'}
                    </button>
                  </div>
                )}
              </div>
            </SectionToggle>

            <SectionToggle
              title="Light Trails Accumulator"
              active={pro.lightTrails.on}
              onToggle={() => onUpdatePro((p) => ({ ...p, lightTrails: { ...p.lightTrails, on: !p.lightTrails.on } }))}
            >
              {pro.lightTrails.on && (
                <>
                  <Slider label="Decay" display={`${pro.lightTrails.length}%`} min={40} max={99} step={1} value={pro.lightTrails.length} onChange={(v) => onUpdatePro((p) => ({ ...p, lightTrails: { ...p.lightTrails, length: v } }))} />
                  <button
                    type="button"
                    onClick={onClearLightTrails}
                    className="h-8 rounded-md bg-white/6 hover:bg-white/10 text-[11px] text-zinc-200 cursor-pointer"
                  >
                    Clear Trail Buffer
                  </button>
                </>
              )}
            </SectionToggle>
          </>
        )}

        {tab === 'overlays' && (
          <>
            <SectionToggle
              title="CinemaScope Black Bars"
              active={pro.blackBars.on}
              onToggle={() => onUpdatePro((p) => ({ ...p, blackBars: { ...p.blackBars, on: !p.blackBars.on } }))}
            >
              {pro.blackBars.on && (
                <select
                  value={pro.blackBars.preset}
                  onChange={(e) => onUpdatePro((p) => ({ ...p, blackBars: { ...p.blackBars, preset: e.target.value } }))}
                  className="h-8 px-2 rounded-md bg-white/6 border border-white/10 text-xs text-white outline-none"
                >
                  <option value="1.85" className="bg-[#141413]">1.85:1 Theatrical Flat</option>
                  <option value="2.35" className="bg-[#141413]">2.35:1 CinemaScope</option>
                  <option value="2.39" className="bg-[#141413]">2.39:1 Anamorphic</option>
                  <option value="2.76" className="bg-[#141413]">2.76:1 Ultra Panavision</option>
                </select>
              )}
            </SectionToggle>

            <SectionToggle
              title="Quartz Date Stamp (&apos;96)"
              active={pro.dateStamp.on}
              onToggle={() => onUpdatePro((p) => ({ ...p, dateStamp: { ...p.dateStamp, on: !p.dateStamp.on } }))}
            >
              {pro.dateStamp.on && (
                <>
                  <select
                    value={pro.dateStamp.style}
                    onChange={(e) => onUpdatePro((p) => ({ ...p, dateStamp: { ...p.dateStamp, style: e.target.value } }))}
                    className="h-8 px-2 rounded-md bg-white/6 border border-white/10 text-xs text-white outline-none"
                  >
                    <option value="ymd" className="bg-[#141413]">&apos;26 12 04 (90s Compact)</option>
                    <option value="dmy" className="bg-[#141413]">04.12.2026 (European)</option>
                    <option value="mdy" className="bg-[#141413]">DEC 04 &apos;26 (35mm Quartz)</option>
                    <option value="time" className="bg-[#141413]">04/12/26 14:42 (Digicam)</option>
                  </select>
                  <Slider label="Font Size" display={`${pro.dateStamp.size}px`} min={10} max={36} step={1} value={pro.dateStamp.size} onChange={(v) => onUpdatePro((p) => ({ ...p, dateStamp: { ...p.dateStamp, size: v } }))} />
                </>
              )}
            </SectionToggle>

            <SectionToggle
              title="Camcorder Timecode HUD"
              active={pro.camcorderHud.on}
              onToggle={() => onUpdatePro((p) => ({ ...p, camcorderHud: { ...p.camcorderHud, on: !p.camcorderHud.on } }))}
            >
              {pro.camcorderHud.on && (
                <select
                  value={pro.camcorderHud.style}
                  onChange={(e) => onUpdatePro((p) => ({ ...p, camcorderHud: { ...p.camcorderHud, style: e.target.value } }))}
                  className="h-8 px-2 rounded-md bg-white/6 border border-white/10 text-xs text-white outline-none"
                >
                  <option value="handycam" className="bg-[#141413]">90s Handycam Hi8</option>
                  <option value="vhsc" className="bg-[#141413]">VHS-C Tape Deck</option>
                  <option value="minidv" className="bg-[#141413]">MiniDV Cinema Timecode</option>
                </select>
              )}
            </SectionToggle>

            <SectionToggle
              title="Custom Film Note Stamp"
              active={pro.customText.on}
              onToggle={() => onUpdatePro((p) => ({ ...p, customText: { ...p.customText, on: !p.customText.on } }))}
            >
              <input
                type="text"
                value={pro.customText.text}
                onChange={(e) => onUpdatePro((p) => ({ ...p, customText: { ...p.customText, text: e.target.value } }))}
                className="h-8 px-2.5 rounded-md bg-white/6 border border-white/10 text-xs text-white font-mono outline-none"
                placeholder="Film note ({TIME} / {DATE})"
              />
              {pro.customText.on && (
                <Slider label="Vertical Position" display={`${pro.customText.y}%`} min={8} max={92} step={1} value={pro.customText.y} onChange={(v) => onUpdatePro((p) => ({ ...p, customText: { ...p.customText, y: v } }))} />
              )}
            </SectionToggle>
          </>
        )}

        {tab === 'capture' && (
          <>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-white">Flash Mode</span>
                <button
                  type="button"
                  onClick={onCycleFlash}
                  className={`px-3 py-1 rounded-md text-xs font-medium capitalize cursor-pointer ${
                    flashMode === 'on' ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/6 text-zinc-200'
                  }`}
                >
                  {flashMode}
                </button>
              </div>
              <Slider
                label="Flash Intensity (Retina)"
                display={`${pro.retinaFlashIntensity}%`}
                min={10}
                max={100}
                step={5}
                value={pro.retinaFlashIntensity}
                onChange={(v) => onUpdatePro((p) => ({ ...p, retinaFlashIntensity: v }))}
              />
            </div>

            <SectionToggle
              title="HDR Tone Mapping"
              active={hdrEnabled}
              onToggle={onToggleHdr}
            />

            <div className="pt-3 border-t border-white/8 flex flex-col gap-2">
              <span className="text-xs font-medium text-white">Self-Timer Countdown</span>
              <div className="grid grid-cols-4 gap-1.5">
                {[0, 3, 5, 10].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onUpdatePro((p) => ({ ...p, timerSec: sec }))}
                    className={`h-8 rounded-md text-xs font-medium cursor-pointer ${
                      pro.timerSec === sec ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                    }`}
                  >
                    {sec === 0 ? 'Off' : `${sec}s`}
                  </button>
                ))}
              </div>
            </div>

            {/* Blackmagic-Inspired Cinema Video Pro Controls */}
            <div className="pt-3 border-t border-white/8 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#facc15] uppercase tracking-wider">Cinema Video (Pro)</span>
                <span className="text-[10px] font-mono text-zinc-400">
                  {pro.cinemaVideo.fps}fps · {pro.cinemaVideo.shutterAngle}°
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[11px] text-zinc-300">Project Frame Rate</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {([24, 25, 30, 60] as const).map((fps) => (
                    <button
                      key={fps}
                      type="button"
                      onClick={() => {
                        onUpdatePro((p) => ({ ...p, cinemaVideo: { ...p.cinemaVideo, fps } }));
                        onChangeCinemaFpsAndAngle?.(fps, pro.cinemaVideo.shutterAngle);
                      }}
                      className={`h-7 rounded-md text-[11px] font-mono cursor-pointer ${
                        pro.cinemaVideo.fps === fps ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                      }`}
                    >
                      {fps} fps
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-300">
                  <span>Shutter Angle</span>
                  <span className="font-mono text-zinc-400">
                    1/{Math.round((pro.cinemaVideo.fps * 360) / pro.cinemaVideo.shutterAngle)}s
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {([90, 180, 270, 360] as const).map((ang) => (
                    <button
                      key={ang}
                      type="button"
                      onClick={() => {
                        onUpdatePro((p) => ({ ...p, cinemaVideo: { ...p.cinemaVideo, shutterAngle: ang } }));
                        onChangeCinemaFpsAndAngle?.(pro.cinemaVideo.fps, ang);
                      }}
                      className={`h-7 rounded-md text-[11px] font-mono cursor-pointer ${
                        pro.cinemaVideo.shutterAngle === ang ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                      }`}
                    >
                      {ang}°
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdatePro((p) => ({ ...p, cinemaVideo: { ...p.cinemaVideo, showHistogram: !p.cinemaVideo.showHistogram } }))}
                  className={`h-8 rounded-md text-[11px] font-medium cursor-pointer ${
                    pro.cinemaVideo.showHistogram ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                  }`}
                >
                  Histogram: {pro.cinemaVideo.showHistogram ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdatePro((p) => ({ ...p, cinemaVideo: { ...p.cinemaVideo, focusPeaking: !p.cinemaVideo.focusPeaking } }))}
                  className={`h-8 rounded-md text-[11px] font-medium cursor-pointer ${
                    pro.cinemaVideo.focusPeaking ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                  }`}
                >
                  Focus Peaking: {pro.cinemaVideo.focusPeaking ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdatePro((p) => ({ ...p, cinemaVideo: { ...p.cinemaVideo, zebras: !p.cinemaVideo.zebras } }))}
                  className={`h-8 rounded-md text-[11px] font-medium cursor-pointer ${
                    pro.cinemaVideo.zebras ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                  }`}
                >
                  Zebras ({pro.cinemaVideo.zebraThreshold}%): {pro.cinemaVideo.zebras ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdatePro((p) => ({ ...p, cinemaVideo: { ...p.cinemaVideo, recordAudio: !p.cinemaVideo.recordAudio } }))}
                  className={`h-8 rounded-md text-[11px] font-medium cursor-pointer ${
                    pro.cinemaVideo.recordAudio ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                  }`}
                >
                  Mic Audio: {pro.cinemaVideo.recordAudio ? 'On' : 'Muted'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-300">Video Bitrate</span>
                <div className="flex items-center gap-1">
                  {([4, 8, 16] as const).map((mbps) => (
                    <button
                      key={mbps}
                      type="button"
                      onClick={() => onUpdatePro((p) => ({ ...p, cinemaVideo: { ...p.cinemaVideo, bitrateMbps: mbps } }))}
                      className={`h-7 px-2 rounded text-[10px] font-mono cursor-pointer ${
                        pro.cinemaVideo.bitrateMbps === mbps ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                      }`}
                    >
                      {mbps} Mbps
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-300">Time-Lapse Interval</span>
                <div className="flex items-center gap-1">
                  {([0.5, 1, 2, 5] as const).map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => onUpdatePro((p) => ({ ...p, cinemaVideo: { ...p.cinemaVideo, timelapseIntervalSec: sec } }))}
                      className={`h-7 px-2 rounded text-[10px] font-mono cursor-pointer ${
                        pro.cinemaVideo.timelapseIntervalSec === sec ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
          </div>
        </>
      )}
    </SwipeBottomSheet>
  );
};
