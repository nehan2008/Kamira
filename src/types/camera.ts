export type ViewfinderStyle = 'slr_split' | 'rangefinder' | 'super8' | 'medium_6x6' | 'clean';

export type RetroShiftProfile =
  | 'off'
  | 'kodachrome_drift'
  | 'super8_celluloid'
  | 'vhs_magnetics'
  | 'chromatic_prism';

export type QuickFocusMode = 'sharp' | 'portrait' | 'soft' | 'tilt';

export type FilterCategory =
  | 'all'
  | 'original'
  | 'film'
  | 'vintage'
  | 'kodak'
  | 'polaroid'
  | 'vhs'
  | 'cinematic'
  | 'bw'
  | 'warm'
  | 'cool'
  | 'retro'
  | 'artistic';

export interface FilterCategoryMeta {
  id: FilterCategory;
  label: string;
}

export const FILTER_CATEGORIES: FilterCategoryMeta[] = [
  { id: 'all', label: 'All' },
  { id: 'original', label: 'Original' },
  { id: 'film', label: 'Film' },
  { id: 'kodak', label: 'Kodak' },
  { id: 'polaroid', label: 'Polaroid' },
  { id: 'vintage', label: 'Vintage' },
  { id: 'vhs', label: 'VHS' },
  { id: 'cinematic', label: 'Cinematic' },
  { id: 'bw', label: 'Black & White' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Cool' },
  { id: 'retro', label: 'Retro' },
  { id: 'artistic', label: 'Artistic' },
];

export interface FilterDefinition {
  id: string;
  label: string;
  category: Exclude<FilterCategory, 'all'>;
  tags: Exclude<FilterCategory, 'all'>[];
  code: string;
}

export const FILTER_CATALOG: FilterDefinition[] = [
  // Original Unfiltered Camera
  { id: 'original', label: 'Original', category: 'original', tags: ['original'], code: 'RAW' },

  // Kodak & Classic Film Stocks
  { id: 'kodak_gold', label: 'Kodak Gold 200', category: 'kodak', tags: ['kodak', 'film', 'warm', 'retro'], code: 'G200' },
  { id: 'kodak_portra', label: 'Kodak Portra 400', category: 'kodak', tags: ['kodak', 'film', 'warm'], code: 'P400' },
  { id: 'kodachrome64', label: "Kodachrome '64", category: 'kodak', tags: ['kodak', 'film', 'vintage', 'retro'], code: 'K64' },
  { id: 'super8', label: "Super 8 '74", category: 'film', tags: ['film', 'retro', 'vintage', 'warm'], code: 'S8' },
  { id: 'polaroid79', label: "Polaroid '79", category: 'polaroid', tags: ['polaroid', 'film', 'retro', 'warm'], code: 'P79' },
  { id: 'polaroid_sx70', label: 'Polaroid SX-70', category: 'polaroid', tags: ['polaroid', 'film', 'vintage', 'cool'], code: 'SX70' },
  { id: 'disposable96', label: "Disposable '96", category: 'film', tags: ['film', 'retro', 'vintage'], code: 'D96' },
  { id: 'warm_analog', label: 'Warm Analog', category: 'warm', tags: ['film', 'warm', 'vintage'], code: 'WA' },
  { id: 'vintage', label: 'Vintage Stock', category: 'vintage', tags: ['vintage', 'film', 'retro'], code: 'VNT' },
  { id: 'warm_matte_film', label: 'Warm Matte Film', category: 'film', tags: ['film', 'warm', 'vintage'], code: 'WMF' },
  { id: 'soft_grain_time_feel', label: 'Soft Grain Feel', category: 'film', tags: ['film', 'vintage', 'retro'], code: 'SGF' },
  { id: 'lomo', label: 'Lomo LC-A', category: 'film', tags: ['film', 'retro', 'vintage'], code: 'LMO' },
  { id: 'disposable_cam', label: 'Disposable Flash', category: 'film', tags: ['film', 'retro'], code: 'FLS' },
  { id: 'film_x', label: 'Film X', category: 'film', tags: ['film', 'kodak'], code: 'FLX' },
  { id: 'film_grain', label: '35mm Grain', category: 'film', tags: ['film', 'vintage'], code: 'GRN' },
  { id: 'light_leaks', label: 'Light Leaks', category: 'film', tags: ['film', 'warm', 'retro'], code: 'LLK' },
  { id: 'monochrome_film', label: 'Kodak Tri-X 400', category: 'bw', tags: ['bw', 'kodak', 'film'], code: 'TX4' },
  { id: 'ccd_digicam', label: 'CCD Digicam', category: 'retro', tags: ['retro', 'cool', 'vintage'], code: 'CCD' },

  // Vintage, VHS & Retro Electronics
  { id: 'vhs87', label: "VHS '87 Tracking", category: 'vhs', tags: ['vhs', 'retro', 'vintage'], code: 'V87' },
  { id: 'vhs_hifi', label: 'VHS Hi-Fi', category: 'vhs', tags: ['vhs', 'retro', 'cool'], code: 'HFI' },
  { id: 'vhs_wide', label: 'VHS Widescreen', category: 'vhs', tags: ['vhs', 'cinematic', 'retro'], code: 'VWS' },
  { id: 'camcorder_rec', label: 'Camcorder Hi8', category: 'vhs', tags: ['vhs', 'retro', 'vintage'], code: 'HI8' },
  { id: 'crt_cam', label: 'CRT Tube', category: 'vintage', tags: ['vintage', 'vhs', 'retro', 'cool'], code: 'CRT' },
  { id: 'blueprint82', label: "Blueprint '82", category: 'cool', tags: ['cool', 'vintage', 'artistic'], code: 'BLU' },
  { id: 'cyberpunk', label: 'Neon Shift', category: 'cool', tags: ['cool', 'artistic'], code: 'CYB' },
  { id: 'neon_shift_stamp', label: 'Neon Timestamp', category: 'retro', tags: ['retro', 'cool', 'artistic'], code: 'NST' },
  { id: 'lockscreen_overlay', label: 'Lockscreen Time', category: 'retro', tags: ['retro', 'cool', 'artistic'], code: 'LOCK' },
  { id: 'thermal', label: 'Thermal IR', category: 'artistic', tags: ['artistic', 'vintage'], code: 'IR' },

  // Cinematic & Tone
  { id: 'cinematic_teal_amber', label: 'Teal & Amber', category: 'cinematic', tags: ['cinematic', 'cool'], code: 'T&A' },
  { id: 'cool_slate', label: 'Cool Slate', category: 'cool', tags: ['cool', 'cinematic'], code: 'SLT' },
  { id: 'noir', label: 'Silver Noir', category: 'bw', tags: ['bw', 'cinematic', 'vintage'], code: 'NOR' },
  { id: 'locked_noir', label: 'LOCKED. Noir', category: 'bw', tags: ['bw', 'cinematic'], code: 'LCK' },
  { id: 'torn_mono_strip', label: 'Torn Mono Strip', category: 'bw', tags: ['bw', 'artistic', 'retro'], code: 'TMS' },
  { id: 'black_and_white', label: 'Classic B&W', category: 'bw', tags: ['bw', 'cinematic'], code: 'B&W' },
  { id: 'drama', label: 'Drama Contrast', category: 'cinematic', tags: ['cinematic'], code: 'DRM' },
  { id: 'clean_bright', label: 'Clean & Bright', category: 'cinematic', tags: ['cinematic', 'cool'], code: 'CLN' },
  { id: 'warmth', label: 'Golden Warmth', category: 'warm', tags: ['warm', 'cinematic'], code: 'WRM' },
  { id: 'colour_grading', label: 'Cinema Grade', category: 'cinematic', tags: ['cinematic', 'cool'], code: 'GRD' },
  { id: 'split_toning', label: 'Split Tone', category: 'cinematic', tags: ['cinematic', 'warm', 'cool'], code: 'SPL' },
  { id: 'hdr_effect', label: 'HDR Tone', category: 'cinematic', tags: ['cinematic'], code: 'HDR' },
  { id: 'tonal_contrast', label: 'Tonal Punch', category: 'cinematic', tags: ['cinematic'], code: 'TON' },
  { id: 'halation', label: 'Cine Halation', category: 'cinematic', tags: ['cinematic', 'film', 'warm'], code: 'HAL' },
  { id: 'vignette', label: 'Optical Vignette', category: 'cinematic', tags: ['cinematic', 'vintage'], code: 'VIG' },
  { id: 'radial_zoom_blur', label: 'Radial Zoom Blur', category: 'cinematic', tags: ['cinematic', 'artistic', 'retro'], code: 'RZB' },
  { id: 'radial_vignette_blur', label: 'Vignette Zoom', category: 'cinematic', tags: ['cinematic', 'vintage', 'artistic'], code: 'RVB' },
  { id: 'life_cinematic', label: 'Life in Cinematic', category: 'cinematic', tags: ['cinematic', 'retro'], code: 'LIF' },
  { id: 'life_now', label: 'Life Timestamp', category: 'cinematic', tags: ['cinematic', 'retro'], code: 'NOW' },

  // ASCII, Braille & Pixel
  { id: 'mono', label: 'Mono ASCII', category: 'bw', tags: ['bw', 'retro', 'artistic'], code: 'ASC' },
  { id: 'phosphor', label: 'Phosphor Green', category: 'retro', tags: ['retro', 'cool', 'artistic'], code: 'P31' },
  { id: 'amber', label: 'Amber CRT', category: 'warm', tags: ['warm', 'retro', 'artistic'], code: 'AMB' },
  { id: 'invert', label: 'Paper Invert', category: 'bw', tags: ['bw', 'artistic'], code: 'INV' },
  { id: 'braille', label: 'Braille HD', category: 'bw', tags: ['bw', 'artistic'], code: 'BRL' },
  { id: 'pixel_hush', label: 'Pixel Hush 8Hz', category: 'retro', tags: ['retro', 'warm', 'artistic'], code: '8HZ' },
  { id: 'pixel16', label: '16-Bit Pixel', category: 'retro', tags: ['retro', 'artistic'], code: '16B' },
  { id: 'ps1', label: "PS1 '98", category: 'retro', tags: ['retro', 'vintage', 'cool'], code: 'PS1' },
  { id: 'gameboy', label: "Game Boy '89", category: 'retro', tags: ['retro', 'vintage'], code: 'GB8' },
  { id: 'dither_noir', label: 'Dither Noir', category: 'bw', tags: ['bw', 'retro', 'artistic'], code: 'DTH' },

  // Artistic
  { id: 'dreamy_pastel_haze', label: 'Dreamy Pastel Haze', category: 'artistic', tags: ['artistic', 'warm', 'retro'], code: 'DPH' },
  { id: 'rounded_life_at_card', label: 'Life At Card', category: 'retro', tags: ['retro', 'vintage', 'artistic'], code: 'LFA' },
  { id: 'vertical_name_script', label: 'Script Side Tag', category: 'warm', tags: ['warm', 'retro', 'artistic'], code: 'VNS' },
  { id: 'grunge_frame_stamp', label: 'Grunge Border', category: 'vintage', tags: ['vintage', 'retro', 'artistic'], code: 'GRF' },
  { id: 'rounded_portrait_time', label: 'Rounded Frame', category: 'warm', tags: ['warm', 'retro', 'polaroid'], code: 'RPT' },
  { id: 'sketch', label: 'Artbook Sketch', category: 'artistic', tags: ['artistic', 'bw'], code: 'SKT' },
  { id: 'chalkboard', label: 'Chalkboard', category: 'artistic', tags: ['artistic', 'cool'], code: 'CHK' },
  { id: 'claymation', label: "Claymation '93", category: 'artistic', tags: ['artistic', 'retro', 'warm'], code: 'CLY' },
  { id: 'watercolor', label: 'Watercolor', category: 'artistic', tags: ['artistic', 'warm'], code: 'WTR' },
  { id: 'comic_book', label: 'Comic Ink', category: 'artistic', tags: ['artistic', 'retro'], code: 'CMK' },
  { id: 'double_exposure', label: 'Double Exposure', category: 'artistic', tags: ['artistic', 'film'], code: 'DBL' },
  { id: 'grunge', label: 'Scratch & Grunge', category: 'vintage', tags: ['vintage', 'artistic', 'warm'], code: 'GRG' },
  { id: 'dreamy_glow', label: 'Dreamy Glow', category: 'artistic', tags: ['artistic', 'warm'], code: 'GLW' },
  { id: 'lens_blur', label: 'Lens Blur', category: 'artistic', tags: ['artistic', 'cinematic'], code: 'LNS' },
  { id: 'selective_blur', label: 'Selective Focus', category: 'artistic', tags: ['artistic', 'cinematic'], code: 'SEL' },
  { id: 'frames', label: 'Border Frame', category: 'artistic', tags: ['artistic', 'polaroid'], code: 'FRM' },
  { id: 'text_effects', label: 'Editorial Stamp', category: 'artistic', tags: ['artistic', 'film'], code: 'TXT' },
];

export const PHOTOGRAPHIC_STYLES = [
  { id: 'standard', label: 'Standard (Neutral)' },
  { id: 'ip_rich', label: 'Rich Contrast' },
  { id: 'ip_vibrant', label: 'Vibrant' },
  { id: 'ip_warm', label: 'Warm Amber' },
  { id: 'ip_cool', label: 'Cool Slate' },
  { id: 'ip_bw', label: 'Stark B&W' },
  { id: 'ip_luminous', label: 'Luminous' },
  { id: 'ip_dramatic', label: 'Dramatic' },
  { id: 'px_realtone', label: 'Real Tone' },
  { id: 'px_pop', label: 'Color Pop' },
  { id: 'px_haze', label: 'Cinematic Haze' },
  { id: 'px_noir', label: 'Noir Contrast' },
  { id: 'px_golden', label: 'Golden Hour' },
];

export const WB_PRESETS: Record<string, { label: string; kelvin: number; tint: number }> = {
  auto: { label: 'Auto WB', kelvin: 5500, tint: 0 },
  daylight: { label: 'Daylight 5500K', kelvin: 5500, tint: 0 },
  cloudy: { label: 'Cloudy 6500K', kelvin: 6500, tint: 6 },
  shade: { label: 'Shade 7500K', kelvin: 7500, tint: 10 },
  tungsten: { label: 'Tungsten 3200K', kelvin: 3200, tint: -6 },
  fluorescent: { label: 'Fluorescent 4000K', kelvin: 4000, tint: 34 },
  flash: { label: 'Flash 5800K', kelvin: 5800, tint: 2 },
};

export const ASPECT_RATIOS: Record<string, number | null> = {
  native: null,
  '3:2': 3 / 2,
  '4:3': 4 / 3,
  '1:1': 1.0,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '2.35:1': 2.35,
  '2.39:1': 2.39,
};

export const HSL_BANDS = [
  { key: 'red', label: 'Red', center: 0, width: 32, hex: '#ef4444' },
  { key: 'orange', label: 'Orange', center: 28, width: 26, hex: '#f97316' },
  { key: 'yellow', label: 'Yellow', center: 56, width: 28, hex: '#eab308' },
  { key: 'green', label: 'Green', center: 118, width: 46, hex: '#22c55e' },
  { key: 'aqua', label: 'Aqua', center: 180, width: 34, hex: '#06b6d4' },
  { key: 'blue', label: 'Blue', center: 225, width: 38, hex: '#3b82f6' },
  { key: 'purple', label: 'Purple', center: 278, width: 34, hex: '#a855f7' },
  { key: 'magenta', label: 'Magenta', center: 326, width: 32, hex: '#ec4899' },
] as const;

export type HslBandKey = (typeof HSL_BANDS)[number]['key'];

export interface LightState {
  exposure: number;
  brightness: number;
  contrast: number;
  highlights: number;
  shadows: number;
  whites: number;
  blacks: number;
}

export interface ColorState {
  temperature: number;
  tint: number;
  saturation: number;
  vibrance: number;
  activeHslBand: HslBandKey;
  hsl: Record<HslBandKey, { h: number; s: number; l: number }>;
}

export interface DetailState {
  sharpness: number;
  structure: number;
  clarity: number;
  texture: number;
  dehaze: number;
  nrLum: number;
  nrColor: number;
}

export interface FxState {
  vignette: { on: boolean; intensity: number; midpoint: number; feather: number };
  grain: { on: boolean; intensity: number; size: number; roughness: number };
  glow: { on: boolean; strength: number; softness: number };
  blur: { on: boolean; mode: 'uniform' | 'radial'; amount: number };
  fade: { on: boolean; amount: number };
  sharpen: { on: boolean; amount: number };
  ca: { on: boolean; amount: number };
  leaks: { on: boolean; style: string; motion: 'animated' | 'static'; intensity: number };
  halation: { on: boolean; intensity: number; spread: number };
}

export interface ProState {
  viewfinderStyle: ViewfinderStyle;
  retroShift: RetroShiftProfile;
  retroShiftIntensity: number;
  focusMode: QuickFocusMode;
  focusPoint: { x: number; y: number };
  isoGrain: 100 | 400 | 800 | 3200;

  falseColor: boolean;
  aspectRatio: string;
  multiGrid: boolean;
  gridThirds: boolean;
  gridGolden: boolean;
  grid4x4: boolean;
  goldenOrient: 'tl' | 'tr' | 'bl' | 'br' | 'grid_only';
  burnGuides: boolean;

  zoom: number;
  zoomShortcuts: number[];
  fisheye: { on: boolean; strength: number; cx: number; cy: number };

  portraitBlur: { on: boolean; blur: number; radius: number };
  bokeh: { on: boolean; shape: string; intensity: number; size: number; softness: number };
  miniature: { on: boolean; orient: 'horizontal' | 'vertical'; pos: number; width: number; blur: number; softness: number };
  tiltShift: { on: boolean; mode: 'linear' | 'radial'; x: number; y: number; area: number; trans: number; blur: number };

  kaleidoscope: { on: boolean; segments: number; rotation: number; cx: number; cy: number };
  mirror: { on: boolean; mode: string; x: number; y: number };
  rgbSplit: { on: boolean; dist: number; angle: number; intensity: number };
  motionTrails: { on: boolean; length: number; intensity: number };
  longExposure: { duration: string };
  lightTrails: { on: boolean; length: number; threshold: number; brightness: number };
  filmBurn: { on: boolean; style: string; pos: string; opacity: number };

  blackBars: { on: boolean; preset: string; thickness: number };
  dateStamp: { on: boolean; style: string; color: string; customDate: string; size: number; x: number; y: number };
  camcorderHud: { on: boolean; style: string; rec: boolean; time: boolean; batt: boolean; tape: boolean; margin: number };
  customText: {
    on: boolean;
    text: string;
    font: string;
    color: string;
    align: CanvasTextAlign;
    size: number;
    opacity: number;
    x: number;
    y: number;
    rotation: number;
    box: boolean;
    boxColor: string;
  };

  motionPhoto: boolean;
  timerSec: number;
  customTimerSec: number;
  timerBeep: boolean;
  timerVibe: boolean;
  intervalOn: boolean;
  intervalSec: number;
  intervalCount: number;
}

export interface CaptureItem {
  id: number;
  timestamp: string;
  kind: 'photo' | 'video';
  primaryUrl: string;
  frames: string[];
  isMotion: boolean;
  filmCode: string;
  caption?: string;
}

export interface GeminiFilmRecipe {
  stockTitle: string;
  lightDiagnosis: string;
  mode: string;
  retroShift: RetroShiftProfile;
  exposureEv: number;
  contrast: number;
  temperature: number;
  grainIso: 100 | 400 | 800 | 3200;
  halation: number;
  vignette: number;
  captionNote: string;
}

export function createDefaultLightState(): LightState {
  return { exposure: 0.0, brightness: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0 };
}

export function createDefaultColorState(): ColorState {
  return {
    temperature: 0,
    tint: 0,
    saturation: 0,
    vibrance: 0,
    activeHslBand: 'red',
    hsl: {
      red: { h: 0, s: 0, l: 0 },
      orange: { h: 0, s: 0, l: 0 },
      yellow: { h: 0, s: 0, l: 0 },
      green: { h: 0, s: 0, l: 0 },
      aqua: { h: 0, s: 0, l: 0 },
      blue: { h: 0, s: 0, l: 0 },
      purple: { h: 0, s: 0, l: 0 },
      magenta: { h: 0, s: 0, l: 0 },
    },
  };
}

export function createDefaultDetailState(): DetailState {
  return { sharpness: 0, structure: 0, clarity: 0, texture: 0, dehaze: 0, nrLum: 0, nrColor: 0 };
}

export function createDefaultFxState(): FxState {
  return {
    vignette: { on: true, intensity: 28, midpoint: 52, feather: 58 },
    grain: { on: true, intensity: 28, size: 1.5, roughness: 50 },
    glow: { on: false, strength: 35, softness: 60 },
    blur: { on: false, mode: 'uniform', amount: 35 },
    fade: { on: false, amount: 40 },
    sharpen: { on: false, amount: 45 },
    ca: { on: false, amount: 35 },
    leaks: { on: false, style: 'warm_corner', motion: 'animated', intensity: 50 },
    halation: { on: false, intensity: 45, spread: 50 },
  };
}

export function createDefaultProState(): ProState {
  return {
    viewfinderStyle: 'slr_split',
    retroShift: 'kodachrome_drift',
    retroShiftIntensity: 55,
    focusMode: 'sharp',
    focusPoint: { x: 0.5, y: 0.44 },
    isoGrain: 400,

    falseColor: false,
    aspectRatio: 'native',
    multiGrid: false,
    gridThirds: true,
    gridGolden: false,
    grid4x4: false,
    goldenOrient: 'tl',
    burnGuides: false,

    zoom: 1.0,
    zoomShortcuts: [1.0, 1.5, 2.0, 3.0, 5.0],
    fisheye: { on: false, strength: 55, cx: 50, cy: 50 },

    portraitBlur: { on: false, blur: 60, radius: 52 },
    bokeh: { on: false, shape: 'circle', intensity: 65, size: 18, softness: 45 },
    miniature: { on: false, orient: 'horizontal', pos: 50, width: 24, blur: 65, softness: 45 },
    tiltShift: { on: false, mode: 'linear', x: 50, y: 50, area: 30, trans: 45, blur: 60 },

    kaleidoscope: { on: false, segments: 8, rotation: 0, cx: 50, cy: 50 },
    mirror: { on: false, mode: 'horizontal', x: 50, y: 50 },
    rgbSplit: { on: false, dist: 14, angle: 0, intensity: 85 },
    motionTrails: { on: false, length: 78, intensity: 70 },
    longExposure: { duration: '2' },
    lightTrails: { on: false, length: 88, threshold: 155, brightness: 85 },
    filmBurn: { on: false, style: 'orange', pos: 'left', opacity: 65 },

    blackBars: { on: false, preset: '2.35', thickness: 12 },
    dateStamp: { on: true, style: 'ymd', color: '#ff6b1a', customDate: '', size: 18, x: 88, y: 92 },
    camcorderHud: { on: false, style: 'handycam', rec: true, time: true, batt: true, tape: true, margin: 5 },
    customText: {
      on: false,
      text: 'KODAK 400 // {TIME}',
      font: 'monospace',
      color: '#f2ece1',
      align: 'center',
      size: 20,
      opacity: 95,
      x: 50,
      y: 84,
      rotation: 0,
      box: true,
      boxColor: '#11100e',
    },

    motionPhoto: true,
    timerSec: 0,
    customTimerSec: 0,
    timerBeep: true,
    timerVibe: true,
    intervalOn: false,
    intervalSec: 2,
    intervalCount: 4,
  };
}
