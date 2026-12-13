import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  ColorState,
  DetailState,
  FILTER_CATALOG,
  FILTER_CATEGORIES,
  FilterCategory,
  FxState,
  HSL_BANDS,
  LightState,
  PHOTOGRAPHIC_STYLES,
  RetroShiftProfile,
  WB_PRESETS,
} from '../types/camera';
import { SwipeBottomSheet } from './SwipeBottomSheet';

export type DarkroomTab = 'filters' | 'light' | 'color' | 'detail' | 'fx' | 'studio';

interface DarkroomDrawerProps {
  open: boolean;
  initialTab?: DarkroomTab;
  tabNonce?: number;
  mode: string;
  styleId: string;
  wbPreset: string;
  isoGrain: number;
  retroShift: RetroShiftProfile;
  retroShiftIntensity: number;
  light: LightState;
  color: ColorState;
  detail: DetailState;
  fx: FxState;
  studio: {
    wbKelvin: number;
    wbTint: number;
    density: number;
    contrast: number;
    noiseGate: number;
    gazeRange: number;
    blinkRate: number;
    autoGlance: boolean;
    followCursor: boolean;
    matrixMode: 'auto' | 'on' | 'off';
  };
  onClose: () => void;
  onResetAll: () => void;
  onSelectMode: (modeId: string) => void;
  onStepMode: (delta: number) => void;
  onSelectStyle: (styleId: string) => void;
  onSelectWb: (wbId: string) => void;
  onChangeIso: (iso: number) => void;
  onChangeRetroShift: (profile: RetroShiftProfile) => void;
  onChangeRetroShiftIntensity: (val: number) => void;
  onUpdateLight: (patch: Partial<LightState>) => void;
  onUpdateColor: (patch: Partial<ColorState>) => void;
  onUpdateHsl: (band: ColorState['activeHslBand'], patch: { h?: number; s?: number; l?: number }) => void;
  onUpdateDetail: (patch: Partial<DetailState>) => void;
  onUpdateFx: <K extends keyof FxState>(key: K, patch: Partial<FxState[K]>) => void;
  onUpdateStudio: (patch: Partial<DarkroomDrawerProps['studio']>) => void;
}

const RETRO_OPTIONS: { id: RetroShiftProfile; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'kodachrome_drift', label: 'Kodachrome' },
  { id: 'super8_celluloid', label: 'Super 8' },
  { id: 'vhs_magnetics', label: 'VHS Drift' },
  { id: 'chromatic_prism', label: 'Prism' },
];

const SliderRow: React.FC<{
  label: string;
  display: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}> = ({ label, display, min, max, step, value, onChange }) => (
  <div className="flex flex-col gap-1.5">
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
  children?: React.ReactNode;
}> = ({ title, active, onToggle, children }) => (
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
        {active ? 'On' : 'Off'}
      </button>
    </div>
    {active && children}
  </div>
);

export const DarkroomDrawer: React.FC<DarkroomDrawerProps> = ({
  open,
  initialTab = 'filters',
  tabNonce,
  mode,
  styleId,
  wbPreset,
  isoGrain,
  retroShift,
  retroShiftIntensity,
  light,
  color,
  detail,
  fx,
  studio,
  onClose,
  onResetAll,
  onSelectMode,
  onStepMode,
  onSelectStyle,
  onSelectWb,
  onChangeIso,
  onChangeRetroShift,
  onChangeRetroShiftIntensity,
  onUpdateLight,
  onUpdateColor,
  onUpdateHsl,
  onUpdateDetail,
  onUpdateFx,
  onUpdateStudio,
}) => {
  const [tab, setTab] = useState<DarkroomTab>(initialTab);
  const [category, setCategory] = useState<FilterCategory>('all');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab, tabNonce]);

  const fmtSigned = (v: number) => (v > 0 ? `+${v}` : String(v));
  const activeBand = HSL_BANDS.find((b) => b.key === color.activeHslBand) || HSL_BANDS[0];
  const activeHsl = color.hsl[color.activeHslBand];
  const visibleFilters =
    category === 'all' ? FILTER_CATALOG : FILTER_CATALOG.filter((f) => f.tags.includes(category));

  return (
    <SwipeBottomSheet open={open} ariaLabel="Darkroom Film and Grading" onClose={onClose}>
      {(scrollRef) => (
        <>
          {/* Header */}
          <div data-sheet-drag className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 shrink-0 cursor-grab active:cursor-grabbing">
            <span className="text-xs font-semibold tracking-[0.14em] uppercase text-white">Darkroom</span>
            <button
              type="button"
              onClick={onResetAll}
              className="px-2 py-1 text-[11px] font-medium text-zinc-400 hover:text-white transition-colors cursor-pointer"
            >
              Reset
            </button>
          </div>

          {/* Underlined Minimal Tab Strip */}
          <div className="grid grid-cols-6 border-b border-white/10 shrink-0 px-2">
            {(['filters', 'light', 'color', 'detail', 'fx', 'studio'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`h-9 text-[11px] font-medium capitalize transition-colors cursor-pointer relative whitespace-nowrap ${
                  tab === t ? 'text-[#facc15]' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t === 'fx' ? 'FX' : t}
                {tab === t && <span className="absolute inset-x-2 bottom-0 h-[1.5px] bg-[#facc15]" />}
              </button>
            ))}
          </div>

          <div ref={scrollRef} className="flex-1 overflow-y-auto darkroom-scroll p-4 flex flex-col gap-4">
            {tab === 'filters' && (
              <>
                {/* Film Stock Category Filter */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">Film &amp; Filters</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onStepMode(-1)}
                        className="w-7 h-7 rounded-md bg-white/6 hover:bg-white/12 flex items-center justify-center text-zinc-300 cursor-pointer"
                        title="Previous Filter ([)"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onStepMode(1)}
                        className="w-7 h-7 rounded-md bg-white/6 hover:bg-white/12 flex items-center justify-center text-zinc-300 cursor-pointer"
                        title="Next Filter (])"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div data-no-sheet-drag className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    {FILTER_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setCategory(cat.id)}
                        className={`h-7 px-2.5 rounded-full text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          category === cat.id
                            ? 'bg-white/14 text-[#facc15]'
                            : 'text-zinc-400 hover:text-white hover:bg-white/6'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  {/* Clean Scrollable Film List */}
                  <div data-no-sheet-drag className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto darkroom-scroll pr-0.5">
                {visibleFilters.map((f) => {
                  const active = mode === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onSelectMode(f.id)}
                      className={`h-8 px-2.5 rounded-lg text-left text-xs flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#facc15]/14 text-[#facc15] font-medium'
                          : 'bg-white/5 text-zinc-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span className="truncate">{f.label}</span>
                      <span className="text-[9px] font-mono text-zinc-500 shrink-0">{f.code}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dynamic Retro-Shift */}
            <div className="pt-3 border-t border-white/8 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-400 uppercase tracking-wider">Dynamic Retro-Shift</span>
                <span className="text-[11px] font-mono text-[#facc15]">{retroShift === 'off' ? 'Off' : `${retroShiftIntensity}%`}</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {RETRO_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeRetroShift(opt.id)}
                    className={`h-8 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer truncate ${
                      retroShift === opt.id
                        ? 'bg-[#facc15]/15 text-[#facc15]'
                        : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {retroShift !== 'off' && (
                <SliderRow
                  label="Drift Intensity"
                  display={`${retroShiftIntensity}%`}
                  min={10}
                  max={100}
                  step={1}
                  value={retroShiftIntensity}
                  onChange={onChangeRetroShiftIntensity}
                />
              )}
            </div>

            {/* Photographic Style & White Balance */}
            <div className="pt-3 border-t border-white/8 grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <label htmlFor="darkroom-style-select" className="text-[10px] font-medium text-zinc-400 uppercase tracking-wider">
                  Camera Style
                </label>
                <select
                  id="darkroom-style-select"
                  value={styleId}
                  onChange={(e) => onSelectStyle(e.target.value)}
                  className="h-8 px-2 rounded-md bg-white/6 border border-white/10 text-xs text-white outline-none cursor-pointer"
                >
                  {PHOTOGRAPHIC_STYLES.map((s) => (
                    <option key={s.id} value={s.id} className="bg-[#141413]">
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="darkroom-wb-select" className="text-[10px] font-medium text-zinc-400 uppercase tracking-wider">
                  White Balance
                </label>
                <select
                  id="darkroom-wb-select"
                  value={wbPreset}
                  onChange={(e) => onSelectWb(e.target.value)}
                  className="h-8 px-2 rounded-md bg-white/6 border border-white/10 text-xs text-white outline-none cursor-pointer"
                >
                  {Object.entries(WB_PRESETS).map(([k, v]) => (
                    <option key={k} value={k} className="bg-[#141413]">
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </>
        )}

        {tab === 'light' && (
          <>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs text-zinc-300">
                <span>Digital Exposure (Post)</span>
                <div className="flex items-center gap-2">
                  {Math.abs(light.exposure) >= 0.05 && (
                    <button
                      type="button"
                      onClick={() => onUpdateLight({ exposure: 0 })}
                      className="text-[10px] font-mono text-[#facc15] hover:underline cursor-pointer"
                    >
                      Reset 0
                    </button>
                  )}
                  <span className="font-mono text-[11px] font-medium text-white tabular-nums">
                    {`${light.exposure > 0 ? '+' : ''}${light.exposure.toFixed(1)} EV`}
                  </span>
                </div>
              </div>
              <input
                type="range"
                min={-3}
                max={3}
                step={0.1}
                value={light.exposure}
                onChange={(e) => onUpdateLight({ exposure: parseFloat(e.target.value) })}
                className="analog-slider"
              />
            </div>
            <SliderRow label="Brightness" display={fmtSigned(light.brightness)} min={-100} max={100} step={1} value={light.brightness} onChange={(v) => onUpdateLight({ brightness: v })} />
            <SliderRow label="Contrast" display={fmtSigned(light.contrast)} min={-100} max={100} step={1} value={light.contrast} onChange={(v) => onUpdateLight({ contrast: v })} />
            <SliderRow label="Highlights" display={fmtSigned(light.highlights)} min={-100} max={100} step={1} value={light.highlights} onChange={(v) => onUpdateLight({ highlights: v })} />
            <SliderRow label="Shadows" display={fmtSigned(light.shadows)} min={-100} max={100} step={1} value={light.shadows} onChange={(v) => onUpdateLight({ shadows: v })} />
            <SliderRow label="Whites" display={fmtSigned(light.whites)} min={-100} max={100} step={1} value={light.whites} onChange={(v) => onUpdateLight({ whites: v })} />
            <SliderRow label="Blacks" display={fmtSigned(light.blacks)} min={-100} max={100} step={1} value={light.blacks} onChange={(v) => onUpdateLight({ blacks: v })} />
          </>
        )}

        {tab === 'color' && (
          <>
            <SliderRow label="Temperature" display={fmtSigned(color.temperature)} min={-100} max={100} step={1} value={color.temperature} onChange={(v) => onUpdateColor({ temperature: v })} />
            <SliderRow label="Tint" display={fmtSigned(color.tint)} min={-100} max={100} step={1} value={color.tint} onChange={(v) => onUpdateColor({ tint: v })} />
            <SliderRow label="Saturation" display={fmtSigned(color.saturation)} min={-100} max={100} step={1} value={color.saturation} onChange={(v) => onUpdateColor({ saturation: v })} />
            <SliderRow label="Vibrance" display={fmtSigned(color.vibrance)} min={-100} max={100} step={1} value={color.vibrance} onChange={(v) => onUpdateColor({ vibrance: v })} />

            <div className="pt-3 border-t border-white/8 flex flex-col gap-3">
              <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">8-Band HSL Mixer</span>
              <div className="grid grid-cols-4 gap-1.5">
                {HSL_BANDS.map((band) => (
                  <button
                    key={band.key}
                    type="button"
                    onClick={() => onUpdateColor({ activeHslBand: band.key })}
                    className={`h-7 rounded-md text-[10px] font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                      color.activeHslBand === band.key
                        ? 'bg-white/14 text-white'
                        : 'bg-white/5 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: band.hex }} />
                    {band.label}
                  </button>
                ))}
              </div>
              <SliderRow label={`${activeBand.label} Hue`} display={fmtSigned(activeHsl.h)} min={-100} max={100} step={1} value={activeHsl.h} onChange={(v) => onUpdateHsl(activeBand.key, { h: v })} />
              <SliderRow label={`${activeBand.label} Saturation`} display={fmtSigned(activeHsl.s)} min={-100} max={100} step={1} value={activeHsl.s} onChange={(v) => onUpdateHsl(activeBand.key, { s: v })} />
              <SliderRow label={`${activeBand.label} Luminance`} display={fmtSigned(activeHsl.l)} min={-100} max={100} step={1} value={activeHsl.l} onChange={(v) => onUpdateHsl(activeBand.key, { l: v })} />
            </div>
          </>
        )}

        {tab === 'detail' && (
          <>
            <SliderRow label="Sharpness" display={String(detail.sharpness)} min={0} max={100} step={1} value={detail.sharpness} onChange={(v) => onUpdateDetail({ sharpness: v })} />
            <SliderRow label="Structure" display={fmtSigned(detail.structure)} min={-100} max={100} step={1} value={detail.structure} onChange={(v) => onUpdateDetail({ structure: v })} />
            <SliderRow label="Clarity" display={fmtSigned(detail.clarity)} min={-100} max={100} step={1} value={detail.clarity} onChange={(v) => onUpdateDetail({ clarity: v })} />
            <SliderRow label="Texture" display={fmtSigned(detail.texture)} min={-100} max={100} step={1} value={detail.texture} onChange={(v) => onUpdateDetail({ texture: v })} />
            <SliderRow label="Dehaze" display={fmtSigned(detail.dehaze)} min={-100} max={100} step={1} value={detail.dehaze} onChange={(v) => onUpdateDetail({ dehaze: v })} />
            <div className="pt-3 border-t border-white/8 flex flex-col gap-3">
              <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">Noise Reduction</span>
              <SliderRow label="Luminance NR" display={String(detail.nrLum)} min={0} max={100} step={1} value={detail.nrLum} onChange={(v) => onUpdateDetail({ nrLum: v })} />
              <SliderRow label="Color NR" display={String(detail.nrColor)} min={0} max={100} step={1} value={detail.nrColor} onChange={(v) => onUpdateDetail({ nrColor: v })} />
            </div>
          </>
        )}

        {tab === 'fx' && (
          <div className="flex flex-col gap-3">
            {/* Smooth ISO Sensitivity Grain */}
            <div className="flex flex-col gap-2">
              <SliderRow
                label="ISO Sensitivity Grain"
                display={`ISO ${Math.round(isoGrain)}`}
                min={100}
                max={3200}
                step={25}
                value={isoGrain}
                onChange={onChangeIso}
              />
              <div className="grid grid-cols-6 gap-1">
                {[100, 200, 400, 800, 1600, 3200].map((iso) => (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => onChangeIso(iso)}
                    className={`h-7 rounded-md text-[11px] font-mono font-medium cursor-pointer ${
                      Math.abs(isoGrain - iso) < 15 ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {iso}
                  </button>
                ))}
              </div>
            </div>

            <SectionToggle title="Film Grain" active={fx.grain.on} onToggle={() => onUpdateFx('grain', { on: !fx.grain.on })}>
              <SliderRow label="Intensity" display={String(fx.grain.intensity)} min={0} max={100} step={1} value={fx.grain.intensity} onChange={(v) => onUpdateFx('grain', { intensity: v })} />
              <SliderRow label="Grain Size" display={`${fx.grain.size.toFixed(2)}×`} min={1} max={4} step={0.25} value={fx.grain.size} onChange={(v) => onUpdateFx('grain', { size: v })} />
              <SliderRow label="Roughness" display={String(fx.grain.roughness)} min={0} max={100} step={1} value={fx.grain.roughness} onChange={(v) => onUpdateFx('grain', { roughness: v })} />
            </SectionToggle>

            <SectionToggle title="Optical Vignette" active={fx.vignette.on} onToggle={() => onUpdateFx('vignette', { on: !fx.vignette.on })}>
              <SliderRow label="Intensity" display={fmtSigned(fx.vignette.intensity)} min={-100} max={100} step={1} value={fx.vignette.intensity} onChange={(v) => onUpdateFx('vignette', { intensity: v })} />
              <SliderRow label="Midpoint" display={String(fx.vignette.midpoint)} min={0} max={100} step={1} value={fx.vignette.midpoint} onChange={(v) => onUpdateFx('vignette', { midpoint: v })} />
              <SliderRow label="Feather" display={String(fx.vignette.feather)} min={0} max={100} step={1} value={fx.vignette.feather} onChange={(v) => onUpdateFx('vignette', { feather: v })} />
            </SectionToggle>

            <SectionToggle title="Halation" active={fx.halation.on} onToggle={() => onUpdateFx('halation', { on: !fx.halation.on })}>
              <SliderRow label="Intensity" display={String(fx.halation.intensity)} min={0} max={100} step={1} value={fx.halation.intensity} onChange={(v) => onUpdateFx('halation', { intensity: v })} />
            </SectionToggle>

            <SectionToggle title="Light Leaks" active={fx.leaks.on} onToggle={() => onUpdateFx('leaks', { on: !fx.leaks.on })}>
              <select
                value={fx.leaks.style}
                onChange={(e) => onUpdateFx('leaks', { style: e.target.value })}
                className="h-8 px-2 rounded-md bg-white/6 border border-white/10 text-xs text-white outline-none"
              >
                <option value="warm_corner" className="bg-[#141413]">Warm Amber Corner</option>
                <option value="prism_streak" className="bg-[#141413]">Prism Rainbow Streak</option>
                <option value="sunset_burn" className="bg-[#141413]">Crimson Sunset Burn</option>
                <option value="dual_edge" className="bg-[#141413]">Dual Edge Film Leak</option>
              </select>
              <SliderRow label="Intensity" display={String(fx.leaks.intensity)} min={0} max={100} step={1} value={fx.leaks.intensity} onChange={(v) => onUpdateFx('leaks', { intensity: v })} />
            </SectionToggle>

            <SectionToggle title="Matte Film Fade" active={fx.fade.on} onToggle={() => onUpdateFx('fade', { on: !fx.fade.on })}>
              <SliderRow label="Fade Lift" display={String(fx.fade.amount)} min={0} max={100} step={1} value={fx.fade.amount} onChange={(v) => onUpdateFx('fade', { amount: v })} />
            </SectionToggle>

            <SectionToggle title="Atmospheric Glow" active={fx.glow.on} onToggle={() => onUpdateFx('glow', { on: !fx.glow.on })}>
              <SliderRow label="Strength" display={String(fx.glow.strength)} min={0} max={100} step={1} value={fx.glow.strength} onChange={(v) => onUpdateFx('glow', { strength: v })} />
              <SliderRow label="Softness" display={String(fx.glow.softness)} min={0} max={100} step={1} value={fx.glow.softness} onChange={(v) => onUpdateFx('glow', { softness: v })} />
            </SectionToggle>

            <SectionToggle title="Chromatic Aberration" active={fx.ca.on} onToggle={() => onUpdateFx('ca', { on: !fx.ca.on })}>
              <SliderRow label="Fringe Shift" display={String(fx.ca.amount)} min={0} max={100} step={1} value={fx.ca.amount} onChange={(v) => onUpdateFx('ca', { amount: v })} />
            </SectionToggle>
          </div>
        )}

        {tab === 'studio' && (
          <>
            <SliderRow label="WB Temp (K)" display={`${studio.wbKelvin}K`} min={2500} max={8500} step={100} value={studio.wbKelvin} onChange={(v) => onUpdateStudio({ wbKelvin: v })} />
            <SliderRow label="WB Tint" display={fmtSigned(studio.wbTint)} min={-100} max={100} step={1} value={studio.wbTint} onChange={(v) => onUpdateStudio({ wbTint: v })} />
            <div className="pt-3 border-t border-white/8 flex flex-col gap-3">
              <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">ASCII &amp; Living Eyes</span>
              <SliderRow label="ASCII Density" display={`${studio.density} cols`} min={50} max={160} step={2} value={studio.density} onChange={(v) => onUpdateStudio({ density: v })} />
              <SliderRow label="ASCII Contrast" display={`${studio.contrast.toFixed(2)}×`} min={0.6} max={2.2} step={0.05} value={studio.contrast} onChange={(v) => onUpdateStudio({ contrast: v })} />
              <SliderRow label="Noise Gate" display={studio.noiseGate.toFixed(2)} min={0} max={0.35} step={0.01} value={studio.noiseGate} onChange={(v) => onUpdateStudio({ noiseGate: v })} />
              <SliderRow label="Eye Gaze Range" display={`${studio.gazeRange.toFixed(2)}×`} min={0} max={2} step={0.05} value={studio.gazeRange} onChange={(v) => onUpdateStudio({ gazeRange: v })} />
              <SliderRow label="Blink Rate" display={`${studio.blinkRate.toFixed(2)}×`} min={0} max={2} step={0.05} value={studio.blinkRate} onChange={(v) => onUpdateStudio({ blinkRate: v })} />
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onUpdateStudio({ autoGlance: !studio.autoGlance })}
                  className={`h-8 rounded-md text-[11px] font-medium cursor-pointer ${
                    studio.autoGlance ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-400'
                  }`}
                >
                  Auto Glance: {studio.autoGlance ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateStudio({ followCursor: !studio.followCursor })}
                  className={`h-8 rounded-md text-[11px] font-medium cursor-pointer ${
                    studio.followCursor ? 'bg-[#facc15]/15 text-[#facc15]' : 'bg-white/5 text-zinc-400'
                  }`}
                >
                  Follow Cursor: {studio.followCursor ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const order: ('auto' | 'on' | 'off')[] = ['auto', 'on', 'off'];
                    onUpdateStudio({ matrixMode: order[(order.indexOf(studio.matrixMode) + 1) % 3] });
                  }}
                  className="col-span-2 h-8 rounded-md text-[11px] font-medium bg-white/5 text-zinc-300 cursor-pointer"
                >
                  Matrix: {studio.matrixMode.toUpperCase()}
                </button>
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
