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
  { id: 'shutter_drag', label: 'Shutter Drag', category: 'cinematic', tags: ['cinematic', 'film', 'retro', 'artistic'], code: 'DRAG' },

  // Kodak & Classic Film Stocks
  { id: 'kodak_gold', label: 'Kodak Gold 200', category: 'kodak', tags: ['kodak', 'film', 'warm', 'retro'], code: 'G200' },
  { id: 'kodak_portra', label: 'Kodak Portra 400', category: 'kodak', tags: ['kodak', 'film', 'warm'], code: 'P400' },
  { id: 'kodachrome64', label: "Kodachrome '64", category: 'kodak', tags: ['kodak', 'film', 'vintage', 'retro'], code: 'K64' },
  { id: 'super8', label: "Super 8 '74", category: 'film', tags: ['film', 'retro', 'vintage', 'warm'], code: 'S8' },
  { id: 'polaroid79', label: "Polaroid '79", category: 'polaroid', tags: ['polaroid', 'film', 'retro', 'warm'], code: 'P79' },
  { id: 'polaroid_sx70', label: 'Polaroid SX-70', category: 'polaroid', tags: ['polaroid', 'film', 'vintage', 'cool'], code: 'SX70' },
  { id: 'disposable96', label: "Disposable '96", category: 'film', tags: ['film', 'retro', 'vintage'], code: 'D96' },
  { id: 'vintage', label: 'Vintage Stock', category: 'vintage', tags: ['vintage', 'film', 'retro'], code: 'VNT' },
  { id: 'warm_matte_film', label: 'Warm Matte Film', category: 'film', tags: ['film', 'warm', 'vintage'], code: 'WMF' },
  { id: 'soft_grain_time_feel', label: 'Soft Grain Feel', category: 'film', tags: ['film', 'vintage', 'retro'], code: 'SGF' },
  { id: 'lomo', label: 'Lomo LC-A', category: 'film', tags: ['film', 'retro', 'vintage'], code: 'LMO' },
  { id: 'film_grain', label: '35mm Grain', category: 'film', tags: ['film', 'vintage'], code: 'GRN' },
  { id: 'light_leaks', label: 'Light Leaks', category: 'film', tags: ['film', 'warm', 'retro'], code: 'LLK' },
  { id: 'monochrome_film', label: 'Kodak Tri-X 400', category: 'bw', tags: ['bw', 'kodak', 'film'], code: 'TX4' },

  // Vintage, VHS & Retro Electronics
  { id: 'vhs87', label: "VHS '87 Tracking", category: 'vhs', tags: ['vhs', 'retro', 'vintage'], code: 'V87' },
  { id: 'vhs_hifi', label: 'VHS Hi-Fi', category: 'vhs', tags: ['vhs', 'retro', 'cool'], code: 'HFI' },
  { id: 'vhs_wide', label: 'VHS Widescreen', category: 'vhs', tags: ['vhs', 'cinematic', 'retro'], code: 'VWS' },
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
  { id: 'warmth', label: 'Golden Warmth', category: 'warm', tags: ['warm', 'cinematic'], code: 'WRM' },
  { id: 'colour_grading', label: 'Cinema Grade', category: 'cinematic', tags: ['cinematic', 'cool'], code: 'GRD' },
  { id: 'split_toning', label: 'Split Tone', category: 'cinematic', tags: ['cinematic', 'warm', 'cool'], code: 'SPL' },
  { id: 'hdr_effect', label: 'HDR Tone', category: 'cinematic', tags: ['cinematic'], code: 'HDR' },
  { id: 'tonal_contrast', label: 'Tonal Punch', category: 'cinematic', tags: ['cinematic'], code: 'TON' },
  { id: 'vignette', label: 'Optical Vignette', category: 'cinematic', tags: ['cinematic', 'vintage'], code: 'VIG' },
  { id: 'radial_zoom_blur', label: 'Radial Zoom Blur', category: 'cinematic', tags: ['cinematic', 'artistic', 'retro'], code: 'RZB' },
  { id: 'radial_vignette_blur', label: 'Vignette Zoom', category: 'cinematic', tags: ['cinematic', 'vintage', 'artistic'], code: 'RVB' },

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
  { id: 'dreamy_glow', label: 'Dreamy Glow', category: 'artistic', tags: ['artistic', 'warm'], code: 'GLW' },
  { id: 'lens_blur', label: 'Lens Blur', category: 'artistic', tags: ['artistic', 'cinematic'], code: 'LNS' },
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

export type ShutterSpeedId =
  | 'auto'
  | '1/1000'
  | '1/250'
  | '1/60'
  | '1/15'
  | '1/4'
  | '1'
  | '2'
  | '5'
  | '10'
  | 'bulb';

export type LongExposureBlendMode = 'balanced' | 'motion_blur' | 'light_trails';

export type ExposureCaptureMethod =
  | 'auto'
  | 'hardware'
  | 'computational'
  | 'hybrid'
  | 'hardware_unsupported_auto';

export interface ShutterSpeedOption {
  id: ShutterSpeedId;
  label: string;
  shortLabel: string;
  seconds: number | null;
  isSlowShutter: boolean;
  description: string;
}

export const SHUTTER_SPEEDS: ShutterSpeedOption[] = [
  { id: 'auto', label: 'Auto', shortLabel: 'AUTO', seconds: null, isSlowShutter: false, description: 'Normal camera shutter' },
  { id: '1/1000', label: '1/1000s', shortLabel: '1/1000', seconds: 0.001, isSlowShutter: false, description: 'Freezes fast motion (HW sensor)' },
  { id: '1/250', label: '1/250s', shortLabel: '1/250', seconds: 0.004, isSlowShutter: false, description: 'Crisp handheld (HW sensor)' },
  { id: '1/60', label: '1/60s', shortLabel: '1/60', seconds: 1 / 60, isSlowShutter: false, description: 'Standard shutter (HW sensor)' },
  { id: '1/15', label: '1/15s', shortLabel: '1/15', seconds: 1 / 15, isSlowShutter: true, description: 'Slower shutter · light blur' },
  { id: '1/4', label: '1/4s', shortLabel: '1/4', seconds: 0.25, isSlowShutter: true, description: 'Handheld shutter drag blur' },
  { id: '1', label: '1s', shortLabel: '1s', seconds: 1, isSlowShutter: true, description: 'Long exposure motion blur' },
  { id: '2', label: '2s', shortLabel: '2s', seconds: 2, isSlowShutter: true, description: 'Long exposure · trails & water' },
  { id: '5', label: '5s', shortLabel: '5s', seconds: 5, isSlowShutter: true, description: 'Extended long exposure' },
  { id: '10', label: '10s', shortLabel: '10s', seconds: 10, isSlowShutter: true, description: 'Very long exposure · night trails' },
  { id: 'bulb', label: 'Bulb', shortLabel: 'BULB', seconds: null, isSlowShutter: true, description: 'Manual start & stop shutter' },
];

export interface CameraExposureCapabilities {
  probed: boolean;
  sourceType: 'demo' | 'image' | 'webcam';
  exposureModeSupported: boolean;
  supportedExposureModes: string[];
  exposureTimeSupported: boolean;
  minExposureUs: number;
  maxExposureUs: number;
  stepExposureUs: number;
  currentExposureMode: string | null;
  currentExposureUs: number | null;
  exposureCompensationSupported: boolean;
  minEv: number;
  maxEv: number;
  stepEv: number;
  currentHardwareEv: number | null;
  exposureLockSupported: boolean;
  imageCaptureSupported: boolean;
  takePhotoSupported: boolean;
  photoCapabilitiesSummary: string;
}

export interface CaptureExposureMeta {
  shutterLabel: string;
  shutterSec: number | null;
  method: ExposureCaptureMethod;
  methodLabel: string;
  framesAccumulated?: number;
  alignedFrames?: number;
  iso: number;
  ev: number;
  hardwareExposureAppliedUs?: number | null;
  hardwareEvApplied?: number | null;
  aeLocked?: boolean;
  exposureSource?: 'hardware' | 'darkroom' | 'neutral';
}

export type CameraDialMode = 'timelapse' | 'slomo' | 'video' | 'photo' | 'motion_photo' | 'pano' | 'timed_burst';

export interface CinemaVideoState {
  fps: 24 | 25 | 30 | 60;
  shutterAngle: 90 | 180 | 270 | 360;
  showHistogram: boolean;
  focusPeaking: boolean;
  peakingColor: 'yellow' | 'green' | 'cyan' | 'red';
  zebras: boolean;
  zebraThreshold: 70 | 85 | 95;
  recordAudio: boolean;
  bitrateMbps: 4 | 8 | 16;
  timelapseIntervalSec: 0.5 | 1 | 2 | 5 | 10;
  slomoSpeed: 0.5 | 0.25;
}

export interface ProState {
  viewfinderStyle: ViewfinderStyle;
  retroShift: RetroShiftProfile;
  retroShiftIntensity: number;
  focusMode: QuickFocusMode;
  focusPoint: { x: number; y: number };
  isoGrain: number;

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
  focusStack: boolean;

  kaleidoscope: { on: boolean; segments: number; rotation: number; cx: number; cy: number };
  mirror: { on: boolean; mode: string; x: number; y: number };
  rgbSplit: { on: boolean; dist: number; angle: number; intensity: number };
  motionTrails: { on: boolean; length: number; intensity: number };
  longExposure: {
    duration: ShutterSpeedId | string;
    blendMode: LongExposureBlendMode;
    alignFrames: boolean;
  };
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

  cinemaVideo: CinemaVideoState;

  retinaFlashIntensity: number;
  timerSec: number;
}

export interface TimedBurstCaptureSummary {
  sessionId: string;
  persistedVideoId: string;
  totalFrames: number;
  intervalSec: number;
  playbackFps: number;
  actualCaptureDurationSec: number;
  videoDurationSec: number;
  width: number;
  height: number;
  fileSizeBytes: number;
  encoderMethod: string;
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
  exposureMeta?: CaptureExposureMeta;
  playbackRate?: number;
  videoModeTag?: 'VIDEO' | 'SLO-MO' | 'TIME-LAPSE' | 'TIMED BURST';
  isPano?: boolean;
  album?: 'camera_roll' | 'timed_burst';
  mimeType?: string;
  downloadFilename?: string;
  timedBurstMeta?: TimedBurstCaptureSummary;
}

export function createDefaultCinemaVideoState(): CinemaVideoState {
  return {
    fps: 24,
    shutterAngle: 180,
    showHistogram: true,
    focusPeaking: false,
    peakingColor: 'yellow',
    zebras: false,
    zebraThreshold: 95,
    recordAudio: true,
    bitrateMbps: 8,
    timelapseIntervalSec: 1,
    slomoSpeed: 0.5,
  };
}

export function createDefaultCameraExposureCapabilities(
  sourceType: 'demo' | 'image' | 'webcam' = 'demo'
): CameraExposureCapabilities {
  return {
    probed: sourceType !== 'webcam',
    sourceType,
    exposureModeSupported: false,
    supportedExposureModes: [],
    exposureTimeSupported: false,
    minExposureUs: 0,
    maxExposureUs: 0,
    stepExposureUs: 0,
    currentExposureMode: null,
    currentExposureUs: null,
    exposureCompensationSupported: false,
    minEv: 0,
    maxEv: 0,
    stepEv: 0.1,
    currentHardwareEv: null,
    exposureLockSupported: false,
    imageCaptureSupported: false,
    takePhotoSupported: false,
    photoCapabilitiesSummary:
      sourceType === 'webcam'
        ? 'Inspecting camera exposure capabilities...'
        : 'Static/demo source — slow shutters use computational frame integration',
  };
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
    focusStack: false,

    kaleidoscope: { on: false, segments: 8, rotation: 0, cx: 50, cy: 50 },
    mirror: { on: false, mode: 'horizontal', x: 50, y: 50 },
    rgbSplit: { on: false, dist: 14, angle: 0, intensity: 85 },
    motionTrails: { on: false, length: 78, intensity: 70 },
    longExposure: { duration: 'auto', blendMode: 'balanced', alignFrames: true },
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

    cinemaVideo: createDefaultCinemaVideoState(),

    retinaFlashIntensity: 75,
    timerSec: 0,
  };
}

export function computeGrainFromIso(iso: number): {
  on: boolean;
  intensity: number;
  size: number;
  roughness: number;
} {
  const clamped = Math.max(100, Math.min(3200, Number(iso) || 400));
  const t = Math.log2(clamped / 100) / 5; // 0 at ISO 100 -> 1 at ISO 3200
  return {
    on: true,
    intensity: Math.round(8 + t * 28), // gentle 8..36 range
    size: Number((1.0 + t * 0.75).toFixed(2)), // fine 1.0..1.75 range
    roughness: Math.round(24 + t * 42), // 24..66 range
  };
}

export type CameraPresetCategory = 'all' | 'night' | 'film' | 'portrait' | 'retro';

export interface CameraPresetDefinition {
  id: string;
  name: string;
  tagline: string;
  badge: string;
  category: Exclude<CameraPresetCategory, 'all'>;
  specs: string[];
  isCustom?: boolean;
  mode: string;
  styleId?: string;
  wbPreset?: string;
  flashMode?: 'off' | 'auto' | 'on';
  hdrEnabled?: boolean;
  isoGrain?: number;
  light?: Partial<LightState>;
  color?: Partial<Omit<ColorState, 'hsl' | 'activeHslBand'>> & {
    hsl?: ColorState['hsl'];
  };
  detail?: Partial<DetailState>;
  fx?: {
    [K in keyof FxState]?: Partial<FxState[K]>;
  };
  pro?: Partial<ProState>;
}

export const CAMERA_PRESETS: CameraPresetDefinition[] = [
  {
    id: 'cinestill_800t',
    name: 'CineStill 800T',
    tagline: 'Tungsten cinema film with cool shadows & signature red halation glow',
    badge: '800T',
    category: 'night',
    specs: ['Tungsten', 'Halation', 'ISO 800'],
    mode: 'cinematic_teal_amber',
    styleId: 'ip_cool',
    wbPreset: 'tungsten',
    flashMode: 'off',
    hdrEnabled: true,
    isoGrain: 800,
    light: { contrast: 14, highlights: -22, shadows: 14 },
    color: { temperature: -16, vibrance: 14 },
    fx: {
      halation: { on: true, intensity: 70, spread: 58 },
      glow: { on: true, strength: 22, softness: 62 },
      vignette: { on: true, intensity: 36, midpoint: 48, feather: 58 },
    },
    pro: {
      retroShift: 'kodachrome_drift',
      retroShiftIntensity: 38,
      viewfinderStyle: 'rangefinder',
    },
  },
  {
    id: 'hong_kong_night',
    name: 'Hong Kong Night',
    tagline: 'Emerald neon shadows, amber halation bloom & CinemaScope matte',
    badge: 'T&A',
    category: 'night',
    specs: ['Teal & Amber', '2.35:1', 'Halation'],
    mode: 'cinematic_teal_amber',
    styleId: 'ip_dramatic',
    wbPreset: 'tungsten',
    flashMode: 'off',
    hdrEnabled: true,
    isoGrain: 800,
    light: { contrast: 16, highlights: -24, shadows: 18 },
    color: { vibrance: 18 },
    fx: {
      halation: { on: true, intensity: 62, spread: 55 },
      glow: { on: true, strength: 26, softness: 65 },
      vignette: { on: true, intensity: 40, midpoint: 48, feather: 58 },
    },
    pro: {
      retroShift: 'kodachrome_drift',
      retroShiftIntensity: 42,
      blackBars: { on: true, preset: '2.35', thickness: 12 },
      viewfinderStyle: 'rangefinder',
    },
  },
  {
    id: 'bleach_bypass',
    name: 'Eterna Bleach Bypass',
    tagline: 'Gritty silver-retention cinema stock with deep shadows & muted tones',
    badge: 'BLC',
    category: 'night',
    specs: ['Muted Color', 'High Contrast', 'ISO 800'],
    mode: 'original',
    styleId: 'ip_dramatic',
    wbPreset: 'auto',
    flashMode: 'off',
    hdrEnabled: false,
    isoGrain: 800,
    light: { contrast: 32, highlights: -16, blacks: -18 },
    color: { saturation: -46, vibrance: -12 },
    detail: { clarity: 22, sharpness: 16 },
    fx: {
      vignette: { on: true, intensity: 42, midpoint: 46, feather: 54 },
    },
    pro: {
      retroShift: 'off',
      viewfinderStyle: 'super8',
    },
  },
  {
    id: 'fuji_classic_chrome',
    name: 'Fuji Classic Chrome',
    tagline: 'Documentary muted hues, crisp midtones & desaturated highlight roll-off',
    badge: 'CC',
    category: 'film',
    specs: ['Documentary', 'Muted Sat', 'ISO 400'],
    mode: 'original',
    styleId: 'ip_rich',
    wbPreset: 'daylight',
    flashMode: 'off',
    hdrEnabled: false,
    isoGrain: 400,
    light: { contrast: 14, highlights: -18, shadows: -10 },
    color: { temperature: 8, saturation: -14, vibrance: 10 },
    detail: { clarity: 10 },
    fx: {
      vignette: { on: true, intensity: 24, midpoint: 54, feather: 60 },
    },
    pro: {
      retroShift: 'kodachrome_drift',
      retroShiftIntensity: 32,
      viewfinderStyle: 'rangefinder',
    },
  },
  {
    id: 'nostalgic_neg',
    name: "Nostalgic Neg '70s",
    tagline: 'Amber-kissed highlights, rich warm shadows & 1970s print atmosphere',
    badge: 'NN70',
    category: 'film',
    specs: ['Amber Tone', 'Matte Fade', 'ISO 400'],
    mode: 'warm_matte_film',
    styleId: 'px_golden',
    wbPreset: 'cloudy',
    flashMode: 'off',
    hdrEnabled: true,
    isoGrain: 400,
    light: { highlights: -16, shadows: 16, contrast: -4 },
    color: { temperature: 18, vibrance: 12 },
    fx: {
      fade: { on: true, amount: 18 },
      glow: { on: true, strength: 18, softness: 60 },
      vignette: { on: true, intensity: 22, midpoint: 54, feather: 62 },
    },
    pro: {
      retroShift: 'kodachrome_drift',
      retroShiftIntensity: 36,
      viewfinderStyle: 'slr_split',
    },
  },
  {
    id: 'kodak_gold_200',
    name: 'Kodak Gold 200',
    tagline: 'Sun-soaked golden hour warmth with vibrant nostalgic consumer film punch',
    badge: 'G200',
    category: 'film',
    specs: ['Golden Warmth', '3:2', 'ISO 200'],
    mode: 'kodak_gold',
    styleId: 'ip_warm',
    wbPreset: 'cloudy',
    flashMode: 'off',
    hdrEnabled: false,
    isoGrain: 200,
    light: { exposure: 0.1, contrast: 12, highlights: -12 },
    color: { temperature: 14, vibrance: 16 },
    fx: {
      vignette: { on: true, intensity: 22, midpoint: 52, feather: 58 },
    },
    pro: {
      aspectRatio: '3:2',
      retroShift: 'kodachrome_drift',
      retroShiftIntensity: 44,
      viewfinderStyle: 'slr_split',
    },
  },
  {
    id: 'street_kodachrome',
    name: "Street Kodachrome '64",
    tagline: 'Crisp documentary contrast with punchy reds & 3:2 rangefinder gate',
    badge: 'K64',
    category: 'film',
    specs: ['3:2 Gate', 'Sharp +28', 'ISO 100'],
    mode: 'kodachrome64',
    styleId: 'ip_rich',
    wbPreset: 'daylight',
    flashMode: 'off',
    hdrEnabled: false,
    isoGrain: 100,
    light: { contrast: 18, blacks: -12 },
    color: { saturation: 6, vibrance: 10 },
    detail: { sharpness: 28, clarity: 16 },
    fx: {
      vignette: { on: true, intensity: 28, midpoint: 50, feather: 54 },
    },
    pro: {
      aspectRatio: '3:2',
      retroShift: 'kodachrome_drift',
      retroShiftIntensity: 55,
      viewfinderStyle: 'rangefinder',
    },
  },
  {
    id: 'ilford_hp5',
    name: 'Ilford HP5 Plus',
    tagline: 'Classic 400-speed photojournalism monochrome with balanced tonal latitude',
    badge: 'HP5',
    category: 'portrait',
    specs: ['Classic B&W', 'Clarity +18', 'ISO 400'],
    mode: 'noir',
    styleId: 'ip_dramatic',
    wbPreset: 'auto',
    flashMode: 'off',
    hdrEnabled: false,
    isoGrain: 400,
    light: { contrast: 20, shadows: 12, blacks: -10 },
    detail: { clarity: 18, structure: 14, sharpness: 14 },
    fx: {
      fade: { on: true, amount: 12 },
      vignette: { on: true, intensity: 30, midpoint: 50, feather: 58 },
    },
    pro: {
      retroShift: 'off',
      viewfinderStyle: 'rangefinder',
    },
  },
  {
    id: 'noir_trix',
    name: 'Tri-X Street Noir',
    tagline: 'High-contrast silver monochrome framed inside a classic 6×6 square',
    badge: 'TX4',
    category: 'portrait',
    specs: ['1:1 6×6', 'Stark B&W', 'ISO 1600'],
    mode: 'monochrome_film',
    styleId: 'ip_bw',
    wbPreset: 'auto',
    flashMode: 'off',
    hdrEnabled: false,
    isoGrain: 1600,
    light: { contrast: 28, blacks: -18, whites: 12 },
    detail: { clarity: 24, structure: 18, sharpness: 20 },
    fx: {
      vignette: { on: true, intensity: 40, midpoint: 46, feather: 52 },
    },
    pro: {
      aspectRatio: '1:1',
      viewfinderStyle: 'medium_6x6',
      retroShift: 'off',
    },
  },
  {
    id: 'party_disposable',
    name: '90s Party Flash',
    tagline: "Hard direct flash disposable punch with '96 quartz date stamp",
    badge: 'D96',
    category: 'retro',
    specs: ['Flash On', "Date '96", 'ISO 800'],
    mode: 'disposable96',
    styleId: 'px_pop',
    wbPreset: 'flash',
    flashMode: 'on',
    hdrEnabled: false,
    isoGrain: 800,
    light: { contrast: 14, blacks: -8 },
    color: { saturation: 10, vibrance: 14 },
    fx: {
      vignette: { on: true, intensity: 34, midpoint: 52, feather: 55 },
      leaks: { on: true, style: 'warm_corner', motion: 'animated', intensity: 32 },
    },
    pro: {
      retroShift: 'kodachrome_drift',
      retroShiftIntensity: 48,
      dateStamp: { on: true, style: 'ymd', color: '#ff6b1a', customDate: '', size: 18, x: 88, y: 92 },
      viewfinderStyle: 'clean',
    },
  },
  {
    id: 'polaroid_sx70_dream',
    name: 'Polaroid SX-70',
    tagline: 'Instant square print cast with dreamy lifted shadows & soft halation',
    badge: 'SX70',
    category: 'retro',
    specs: ['1:1 Instant', 'Matte Fade', 'ISO 400'],
    mode: 'polaroid_sx70',
    styleId: 'px_haze',
    wbPreset: 'daylight',
    flashMode: 'off',
    hdrEnabled: false,
    isoGrain: 400,
    light: { exposure: 0.1, contrast: -8, shadows: 16 },
    fx: {
      fade: { on: true, amount: 26 },
      glow: { on: true, strength: 24, softness: 64 },
      vignette: { on: true, intensity: 28, midpoint: 50, feather: 58 },
    },
    pro: {
      aspectRatio: '1:1',
      viewfinderStyle: 'medium_6x6',
      retroShift: 'off',
    },
  },
  {
    id: 'ccd_digicam_2003',
    name: 'CCD Digicam 2003',
    tagline: 'Early-2000s compact digital sensor punch, crisp edge sharpness & timestamp',
    badge: 'CCD',
    category: 'retro',
    specs: ['Digicam', 'Time Stamp', 'ISO 100'],
    mode: 'original',
    styleId: 'px_pop',
    wbPreset: 'auto',
    flashMode: 'auto',
    hdrEnabled: false,
    isoGrain: 100,
    light: { contrast: 18, highlights: 12 },
    color: { temperature: -6, vibrance: 10 },
    detail: { sharpness: 26 },
    fx: {
      vignette: { on: true, intensity: 18, midpoint: 56, feather: 60 },
    },
    pro: {
      dateStamp: { on: true, style: 'time', color: '#ff6b1a', customDate: '', size: 16, x: 86, y: 92 },
      viewfinderStyle: 'clean',
      retroShift: 'off',
    },
  },
  {
    id: 'vhs_camcorder',
    name: "VHS '87 Camcorder",
    tagline: '16:9 analog tape tracking drift, chroma fringe & Handycam HUD',
    badge: 'V87',
    category: 'retro',
    specs: ['16:9', 'OSD HUD', 'VHS Drift'],
    mode: 'vhs87',
    styleId: 'standard',
    wbPreset: 'fluorescent',
    flashMode: 'off',
    hdrEnabled: false,
    isoGrain: 800,
    light: { contrast: 8, shadows: 10 },
    fx: {
      ca: { on: true, amount: 42 },
      fade: { on: true, amount: 18 },
      vignette: { on: true, intensity: 30, midpoint: 52, feather: 58 },
    },
    pro: {
      retroShift: 'vhs_magnetics',
      retroShiftIntensity: 68,
      camcorderHud: { on: true, style: 'handycam', rec: true, time: true, batt: true, tape: true, margin: 5 },
      viewfinderStyle: 'super8',
    },
  },
];

export type UniqueEffectId =
  | 'tilt_miniature'
  | 'tilt_radial'
  | 'focus_stack'
  | 'motion_trails'
  | 'light_trails'
  | 'prism_split'
  | 'fisheye_lens'
  | 'star_bokeh'
  | 'kaleidoscope_prism'
  | 'mirror_quad';

export interface UniqueEffectDefinition {
  id: UniqueEffectId;
  name: string;
  tagline: string;
  badge: string;
  specs: string[];
}

export const UNIQUE_EFFECTS: UniqueEffectDefinition[] = [
  {
    id: 'tilt_miniature',
    name: 'Tilt-Shift Miniature',
    tagline: 'Linear shallow-plane blur that turns scenes into miniature scale models; tap preview to move focal slice',
    badge: 'TILT',
    specs: ['Tilt Plane', 'Toy Color', 'Baked Save'],
  },
  {
    id: 'tilt_radial',
    name: 'Radial Tilt Focus',
    tagline: 'Circular optical sweet-spot anchored to your tap-to-focus point with creamy radial edge falloff',
    badge: 'RAD',
    specs: ['Radial Blur', 'Tap Anchor', 'Baked Save'],
  },
  {
    id: 'focus_stack',
    name: 'Focus Stacking',
    tagline: 'Captures & fuses 3 focal planes with Laplacian edge maximization for tack-sharp front-to-back depth',
    badge: 'STACK',
    specs: ['3-Plane', 'Deep f/16', 'Auto Fuse'],
  },
  {
    id: 'motion_trails',
    name: 'Motion Trails',
    tagline: 'Live directional shutter-drag ghosts while keeping stationary subjects crisp on capture',
    badge: 'MTRL',
    specs: ['Ghost Trail', 'Live Blend', 'Baked Save'],
  },
  {
    id: 'light_trails',
    name: 'Light Trails',
    tagline: 'Peak-luminance light painting accumulator for headlights, neon & sparklers straight in camera',
    badge: 'LTRL',
    specs: ['Peak Hold', 'Light Paint', 'Baked Save'],
  },
  {
    id: 'prism_split',
    name: 'Prism RGB Split',
    tagline: 'Optical glass prism channel refraction separating red & cyan fringes across edges',
    badge: 'PRSM',
    specs: ['Chromatic', '22° Angle', 'Baked Save'],
  },
  {
    id: 'fisheye_lens',
    name: 'Fisheye 8mm Lens',
    tagline: 'Ultra-wide barrel distortion curved straight out of the camera shutter',
    badge: '8MM',
    specs: ['Barrel Warp', 'Wide FOV', 'Baked Save'],
  },
  {
    id: 'star_bokeh',
    name: 'Starburst Bokeh',
    tagline: 'Subject-masked f/1.4 background separation paired with sculpted starburst specular highlights',
    badge: 'STAR',
    specs: ['Depth Mask', 'Star Bokeh', 'Baked Save'],
  },
  {
    id: 'kaleidoscope_prism',
    name: 'Kaleidoscope Prism',
    tagline: '8-facet optical kaleidoscope mirror prism baked directly into saved photographs',
    badge: 'KLD',
    specs: ['8-Facet', 'Symmetry', 'Baked Save'],
  },
  {
    id: 'mirror_quad',
    name: 'Quad Mirror Prism',
    tagline: 'Four-way architectural reflection lens effect captured live without editing',
    badge: 'QUAD',
    specs: ['4-Way', 'Reflection', 'Baked Save'],
  },
];

