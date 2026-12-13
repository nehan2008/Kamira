import {
  CameraExposureCapabilities,
  CaptureExposureMeta,
  LongExposureBlendMode,
  SHUTTER_SPEEDS,
  ShutterSpeedOption,
} from '../types/camera';

export interface ExposurePlan {
  option: ShutterSpeedOption;
  method: CaptureExposureMeta['method'];
  badge: string;
  detailLabel: string;
  usesHardwareExposure: boolean;
  usesComputationalAccumulation: boolean;
  hardwareSupportedForSelection: boolean;
  targetDurationMs: number;
  isBulb: boolean;
}

export function findShutterOption(id: string | undefined): ShutterSpeedOption {
  if (!id) return SHUTTER_SPEEDS[0];
  const exact = SHUTTER_SPEEDS.find((s) => s.id === id);
  if (exact) return exact;
  // Backward compatibility for legacy numeric duration strings ('4', '8', etc.)
  const num = parseFloat(id);
  if (Number.isFinite(num) && num > 0) {
    return {
      id: '2',
      label: `${num}s`,
      shortLabel: `${num}s`,
      seconds: num,
      isSlowShutter: num >= 1 / 15,
      description: 'Custom long exposure duration',
    };
  }
  return SHUTTER_SPEEDS[0];
}

export function formatExposureSeconds(sec: number): string {
  if (sec <= 0) return '0s';
  if (sec < 0.25) {
    const denom = Math.max(1, Math.round(1 / sec));
    return `1/${denom}s`;
  }
  if (sec < 1) return `${sec.toFixed(2)}s`;
  return Number.isInteger(sec) ? `${sec}s` : `${sec.toFixed(1)}s`;
}

export interface EffectiveEvRange {
  supported: boolean;
  min: number;
  max: number;
  step: number;
  restrictedToHardware: boolean;
}

export function getEffectiveEvRange(caps: CameraExposureCapabilities): EffectiveEvRange {
  if (
    caps.sourceType !== 'webcam' ||
    !caps.exposureCompensationSupported ||
    caps.maxEv <= caps.minEv ||
    !(caps.minEv < 0 && caps.maxEv > 0)
  ) {
    return {
      supported: false,
      min: 0,
      max: 0,
      step: 0.1,
      restrictedToHardware: false,
    };
  }
  const min = Math.max(-3, Number(caps.minEv.toFixed(3)));
  const max = Math.min(3, Number(caps.maxEv.toFixed(3)));
  if (max <= min) {
    return {
      supported: false,
      min: 0,
      max: 0,
      step: 0.1,
      restrictedToHardware: false,
    };
  }
  const rawStep = caps.stepEv > 0 ? caps.stepEv : 0.1;
  // Cap step sensibly so slider remains responsive on coarse steps, while keeping native step accuracy
  const step = Math.max(0.05, Math.min(max - min, Number(rawStep.toFixed(4))));
  return {
    supported: true,
    min,
    max,
    step,
    restrictedToHardware: caps.minEv > -3 || caps.maxEv < 3,
  };
}

/**
 * Quantizes target EV against 0.0 EV center so 0.0 EV is always exact even when
 * hardware step is 1/3 EV (e.g. 0.3333) and min is -2.0.
 */
export function quantizeEvForHardware(targetEv: number, caps: CameraExposureCapabilities): number {
  const range = getEffectiveEvRange(caps);
  if (!range.supported) return 0;
  const clamped = Math.max(range.min, Math.min(range.max, Number.isFinite(targetEv) ? targetEv : 0));
  const step = Math.max(0.05, range.step);
  // Snap near-zero explicitly to 0.0 EV when 0 lies within hardware bounds
  if (range.min <= 0 && range.max >= 0 && Math.abs(clamped) < step * 0.35) {
    return 0;
  }
  const snapped = Math.round(clamped / step) * step;
  const bounded = Math.max(range.min, Math.min(range.max, snapped));
  return Math.abs(bounded) < 0.005 ? 0 : Number(bounded.toFixed(3));
}

export function formatEvValue(ev: number): string {
  const safe = Math.abs(ev) < 0.04 ? 0 : ev;
  const sign = safe > 0 ? '+' : '';
  return `${sign}${safe.toFixed(1)} EV`;
}

export async function probeCameraExposureCapabilities(
  track: MediaStreamTrack | null | undefined,
  sourceType: 'demo' | 'image' | 'webcam'
): Promise<CameraExposureCapabilities> {
  if (sourceType !== 'webcam' || !track) {
    return {
      probed: true,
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
        sourceType === 'image'
          ? 'Loaded photo — slow shutters run multi-frame computational blend'
          : 'Demo viewfinder — slow shutters integrate live frames computationally',
    };
  }

  let exposureModeSupported = false;
  let supportedExposureModes: string[] = [];
  let exposureTimeSupported = false;
  let minExposureUs = 0;
  let maxExposureUs = 0;
  let stepExposureUs = 0;
  let currentExposureMode: string | null = null;
  let currentExposureUs: number | null = null;
  let exposureCompensationSupported = false;
  let minEv = 0;
  let maxEv = 0;
  let stepEv = 0.1;
  let currentHardwareEv: number | null = null;

  try {
    if (track.getCapabilities) {
      const caps = track.getCapabilities() as MediaTrackCapabilities & {
        exposureMode?: string[];
        exposureTime?: { min?: number; max?: number; step?: number };
        exposureCompensation?: { min?: number; max?: number; step?: number };
      };
      if (Array.isArray(caps.exposureMode) && caps.exposureMode.length > 0) {
        exposureModeSupported = true;
        supportedExposureModes = caps.exposureMode;
      }
      if (
        caps.exposureTime &&
        typeof caps.exposureTime.min === 'number' &&
        typeof caps.exposureTime.max === 'number' &&
        caps.exposureTime.max > caps.exposureTime.min
      ) {
        exposureTimeSupported = true;
        // W3C Media Capture Image Capture reports exposureTime in 100-microsecond units
        minExposureUs = caps.exposureTime.min * 100;
        maxExposureUs = caps.exposureTime.max * 100;
        stepExposureUs = (caps.exposureTime.step || 1) * 100;
      }
      if (
        caps.exposureCompensation &&
        typeof caps.exposureCompensation.min === 'number' &&
        typeof caps.exposureCompensation.max === 'number' &&
        caps.exposureCompensation.max > caps.exposureCompensation.min
      ) {
        exposureCompensationSupported = true;
        minEv = caps.exposureCompensation.min;
        maxEv = caps.exposureCompensation.max;
        stepEv =
          typeof caps.exposureCompensation.step === 'number' && caps.exposureCompensation.step > 0
            ? caps.exposureCompensation.step
            : 0.1;
      }
    }
    if (track.getSettings) {
      const settings = track.getSettings() as MediaTrackSettings & {
        exposureMode?: string;
        exposureTime?: number;
        exposureCompensation?: number;
      };
      if (typeof settings.exposureMode === 'string') {
        currentExposureMode = settings.exposureMode;
      }
      if (typeof settings.exposureTime === 'number') {
        currentExposureUs = settings.exposureTime * 100;
      }
      if (typeof settings.exposureCompensation === 'number' && Number.isFinite(settings.exposureCompensation)) {
        currentHardwareEv = settings.exposureCompensation;
      }
    }
  } catch {
    // Track capabilities unavailable
  }

  let imageCaptureSupported = false;
  let takePhotoSupported = false;
  let photoNotes = '';

  try {
    const IC = (typeof window !== 'undefined'
      ? (window as unknown as {
          ImageCapture?: new (t: MediaStreamTrack) => {
            getPhotoCapabilities?: () => Promise<Record<string, unknown>>;
            takePhoto?: () => Promise<Blob>;
          };
        }).ImageCapture
      : undefined);
    if (typeof IC === 'function') {
      imageCaptureSupported = true;
      const ic = new IC(track);
      takePhotoSupported = typeof ic.takePhoto === 'function';
      if (typeof ic.getPhotoCapabilities === 'function') {
        const photoCaps = await ic.getPhotoCapabilities();
        const iw = photoCaps?.imageWidth as { max?: number } | undefined;
        const ih = photoCaps?.imageHeight as { max?: number } | undefined;
        if (iw?.max && ih?.max) {
          photoNotes = `ImageCapture ${iw.max}×${ih.max}`;
        }
        // Check if photoCaps reports exposureCompensation range when track.getCapabilities omitted it
        const pEv = photoCaps?.exposureCompensation as { min?: number; max?: number; step?: number } | undefined;
        if (
          !exposureCompensationSupported &&
          pEv &&
          typeof pEv.min === 'number' &&
          typeof pEv.max === 'number' &&
          pEv.max > pEv.min
        ) {
          // Track constraints still require track capability support; keep photoNotes informed honestly
          photoNotes = photoNotes
            ? `${photoNotes} · Photo EV ${pEv.min}..+${pEv.max}`
            : `Photo EV ${pEv.min}..+${pEv.max}`;
        }
      }
    }
  } catch {
    // ImageCapture photo capabilities unsupported on this track
  }

  // Exposure Lock requires at least one non-continuous lockable mode ('manual' or 'single-shot') alongside AE
  const exposureLockSupported =
    exposureModeSupported &&
    (supportedExposureModes.includes('manual') || supportedExposureModes.includes('single-shot'));

  const parts: string[] = [];
  if (exposureCompensationSupported) {
    parts.push(`EV ${minEv.toFixed(1)}..+${maxEv.toFixed(1)} (step ${stepEv.toFixed(2)})`);
  } else {
    parts.push('Hardware EV unsupported');
  }
  if (exposureTimeSupported && supportedExposureModes.includes('manual')) {
    parts.push(`Shutter ${formatExposureSeconds(minExposureUs / 1e6)}–${formatExposureSeconds(maxExposureUs / 1e6)}`);
  } else if (exposureModeSupported) {
    parts.push(`AE: ${supportedExposureModes.join('/')}`);
  }
  if (photoNotes) parts.push(photoNotes);

  return {
    probed: true,
    sourceType: 'webcam',
    exposureModeSupported,
    supportedExposureModes,
    exposureTimeSupported,
    minExposureUs,
    maxExposureUs,
    stepExposureUs,
    currentExposureMode,
    currentExposureUs,
    exposureCompensationSupported,
    minEv,
    maxEv,
    stepEv,
    currentHardwareEv,
    exposureLockSupported,
    imageCaptureSupported,
    takePhotoSupported,
    photoCapabilitiesSummary: parts.join(' · '),
  };
}

export interface HardwareExposureApplyResult {
  applied: boolean;
  appliedEv: number | null;
  appliedMode: string | null;
  aeLockedApplied: boolean;
  error: string | null;
}

/**
 * Applies genuine hardware camera Exposure Compensation (EV stops) and Auto-Exposure / AE-Lock
 * directly on the active MediaStreamTrack via W3C MediaTrackConstraints.
 * Never restarts the camera or substitutes artificial digital brightness filters.
 */
export async function applyHardwareExposureCompensation(
  track: MediaStreamTrack | null | undefined,
  targetEv: number,
  aeLocked: boolean,
  caps: CameraExposureCapabilities,
  manualShutterLocked = false
): Promise<HardwareExposureApplyResult> {
  if (!track || track.readyState !== 'live' || caps.sourceType !== 'webcam') {
    return {
      applied: false,
      appliedEv: null,
      appliedMode: null,
      aeLockedApplied: false,
      error: 'Camera is unavailable or session has ended.',
    };
  }
  if (!track.applyConstraints) {
    return {
      applied: false,
      appliedEv: null,
      appliedMode: null,
      aeLockedApplied: false,
      error: 'Browser does not support live camera track constraints.',
    };
  }

  const effectiveRange = getEffectiveEvRange(caps);
  const canRestoreContinuousAe =
    !aeLocked &&
    !manualShutterLocked &&
    caps.exposureModeSupported &&
    (caps.supportedExposureModes.includes('continuous') || caps.supportedExposureModes.includes('single-shot'));

  if (!effectiveRange.supported && !aeLocked && !canRestoreContinuousAe) {
    return {
      applied: false,
      appliedEv: null,
      appliedMode: caps.currentExposureMode,
      aeLockedApplied: false,
      error: 'Hardware EV compensation is not supported by this camera/browser.',
    };
  }

  const quantizedEv = effectiveRange.supported ? quantizeEvForHardware(targetEv, caps) : 0;
  const advancedConstraint: Record<string, unknown> = {};
  let preSwitchContinuousMode: string | null = null;

  if (aeLocked) {
    if (!caps.exposureLockSupported) {
      return {
        applied: false,
        appliedEv: caps.currentHardwareEv,
        appliedMode: caps.currentExposureMode,
        aeLockedApplied: false,
        error: 'Exposure Lock (AE-L) is not supported by this camera.',
      };
    }
    if (caps.supportedExposureModes.includes('manual')) {
      advancedConstraint.exposureMode = 'manual';
      if (track.getSettings && caps.exposureTimeSupported) {
        const cur = track.getSettings() as MediaTrackSettings & { exposureTime?: number };
        if (typeof cur.exposureTime === 'number' && cur.exposureTime > 0) {
          advancedConstraint.exposureTime = cur.exposureTime;
        }
      }
    } else if (caps.supportedExposureModes.includes('single-shot')) {
      advancedConstraint.exposureMode = 'single-shot';
    }
    if (effectiveRange.supported) {
      advancedConstraint.exposureCompensation = quantizedEv;
    }
  } else {
    // Keep Auto Exposure active whenever EV compensation is applied (unless manual shutter speed owns mode)
    if (!manualShutterLocked && caps.exposureModeSupported) {
      const aeMode = caps.supportedExposureModes.includes('continuous')
        ? 'continuous'
        : caps.supportedExposureModes.includes('single-shot')
        ? 'single-shot'
        : null;
      if (aeMode) {
        const liveMode =
          (track.getSettings?.() as (MediaTrackSettings & { exposureMode?: string }) | undefined)?.exposureMode ??
          caps.currentExposureMode;
        if (liveMode === 'manual' && effectiveRange.supported) {
          // Step manual -> continuous first so UVC drivers unlock exposureTime before applying EV bias
          preSwitchContinuousMode = aeMode;
        } else {
          advancedConstraint.exposureMode = aeMode;
        }
      }
    }
    if (effectiveRange.supported) {
      advancedConstraint.exposureCompensation = quantizedEv;
    }
  }

  if (!preSwitchContinuousMode && Object.keys(advancedConstraint).length === 0) {
    return {
      applied: false,
      appliedEv: null,
      appliedMode: null,
      aeLockedApplied: false,
      error: 'No applicable hardware exposure constraints available.',
    };
  }

  try {
    if (preSwitchContinuousMode) {
      await track.applyConstraints({
        advanced: [{ exposureMode: preSwitchContinuousMode } as MediaTrackConstraintSet],
      });
    }
    if (Object.keys(advancedConstraint).length > 0) {
      await track.applyConstraints({
        advanced: [advancedConstraint as MediaTrackConstraintSet],
      });
    }

    let readBackEv: number | null = effectiveRange.supported ? quantizedEv : null;
    let readBackMode: string | null =
      typeof advancedConstraint.exposureMode === 'string'
        ? advancedConstraint.exposureMode
        : preSwitchContinuousMode;
    if (track.getSettings) {
      const s = track.getSettings() as MediaTrackSettings & {
        exposureCompensation?: number;
        exposureMode?: string;
      };
      if (typeof s.exposureCompensation === 'number' && Number.isFinite(s.exposureCompensation)) {
        readBackEv = s.exposureCompensation;
      }
      if (typeof s.exposureMode === 'string') {
        readBackMode = s.exposureMode;
      }
    }

    const lockVerified =
      !aeLocked || readBackMode === 'manual' || readBackMode === 'single-shot';

    if (aeLocked && !lockVerified) {
      return {
        applied: false,
        appliedEv: readBackEv,
        appliedMode: readBackMode,
        aeLockedApplied: false,
        error: 'Camera ignored Exposure Lock constraint and kept continuous AE.',
      };
    }

    return {
      applied: true,
      appliedEv: readBackEv,
      appliedMode: readBackMode,
      aeLockedApplied: aeLocked && lockVerified,
      error: null,
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.message
        ? err.message
        : 'Camera rejected exposure adjustment.';
    return {
      applied: false,
      appliedEv: null,
      appliedMode: null,
      aeLockedApplied: false,
      error: msg,
    };
  }
}

export async function resetHardwareExposure(
  track: MediaStreamTrack | null | undefined,
  caps: CameraExposureCapabilities
): Promise<HardwareExposureApplyResult> {
  return applyHardwareExposureCompensation(track, 0, false, caps, false);
}

export async function applyHardwareShutterConstraint(
  track: MediaStreamTrack | null | undefined,
  option: ShutterSpeedOption,
  caps: CameraExposureCapabilities
): Promise<{ applied: boolean; actualUs: number | null; coversFullDuration: boolean }> {
  if (!track?.applyConstraints || caps.sourceType !== 'webcam') {
    return { applied: false, actualUs: null, coversFullDuration: false };
  }

  if (option.id === 'auto') {
    if (!caps.exposureModeSupported) {
      return { applied: false, actualUs: null, coversFullDuration: true };
    }
    const autoMode = caps.supportedExposureModes.includes('continuous')
      ? 'continuous'
      : caps.supportedExposureModes.includes('single-shot')
      ? 'single-shot'
      : null;
    if (!autoMode) return { applied: false, actualUs: null, coversFullDuration: true };
    try {
      await track.applyConstraints({
        advanced: [{ exposureMode: autoMode } as MediaTrackConstraintSet],
      });
      return { applied: true, actualUs: null, coversFullDuration: true };
    } catch {
      return { applied: false, actualUs: null, coversFullDuration: true };
    }
  }

  if (!caps.exposureTimeSupported || !caps.supportedExposureModes.includes('manual')) {
    return { applied: false, actualUs: null, coversFullDuration: false };
  }

  const targetSec = option.seconds ?? 2.0; // For bulb, push sensor exposure up toward its max
  const targetUs = targetSec * 1_000_000;
  const clampedUs = Math.max(caps.minExposureUs, Math.min(caps.maxExposureUs, targetUs));
  const stepUs = Math.max(100, caps.stepExposureUs || 100);
  const quantizedUs = Math.round(clampedUs / stepUs) * stepUs;
  const val100us = Math.max(1, Math.round(quantizedUs / 100));

  try {
    await track.applyConstraints({
      advanced: [
        {
          exposureMode: 'manual',
          exposureTime: val100us,
        } as MediaTrackConstraintSet,
      ],
    });
    let actualUs: number | null = val100us * 100;
    if (track.getSettings) {
      const s = track.getSettings() as MediaTrackSettings & { exposureTime?: number; exposureMode?: string };
      if (typeof s.exposureTime === 'number') {
        actualUs = s.exposureTime * 100;
      }
      if (s.exposureMode && s.exposureMode !== 'manual') {
        return { applied: false, actualUs, coversFullDuration: false };
      }
    }
    const coversFull =
      option.id !== 'bulb' &&
      targetUs >= caps.minExposureUs * 0.85 &&
      targetUs <= caps.maxExposureUs * 1.15;
    return { applied: true, actualUs, coversFullDuration: coversFull };
  } catch {
    return { applied: false, actualUs: null, coversFullDuration: false };
  }
}

export function resolveExposurePlan(
  option: ShutterSpeedOption,
  caps: CameraExposureCapabilities
): ExposurePlan {
  if (option.id === 'auto') {
    return {
      option,
      method: 'auto',
      badge: 'AUTO',
      detailLabel: 'Auto Shutter',
      usesHardwareExposure: false,
      usesComputationalAccumulation: false,
      hardwareSupportedForSelection: true,
      targetDurationMs: 0,
      isBulb: false,
    };
  }

  const isBulb = option.id === 'bulb';
  const targetDurationMs = isBulb ? 60000 : Math.round((option.seconds || 1) * 1000);
  const hwManualReady =
    caps.sourceType === 'webcam' &&
    caps.exposureTimeSupported &&
    caps.supportedExposureModes.includes('manual');

  if (hwManualReady && !isBulb && option.seconds !== null) {
    const targetUs = option.seconds * 1_000_000;
    if (targetUs >= caps.minExposureUs * 0.85 && targetUs <= caps.maxExposureUs * 1.15) {
      return {
        option,
        method: 'hardware',
        badge: 'HW',
        detailLabel: `Hardware Sensor ${option.label}`,
        usesHardwareExposure: true,
        usesComputationalAccumulation: false,
        hardwareSupportedForSelection: true,
        targetDurationMs,
        isBulb: false,
      };
    }

    if (targetUs > caps.maxExposureUs * 1.15 && option.isSlowShutter) {
      return {
        option,
        method: 'hybrid',
        badge: 'HW+COMP',
        detailLabel: `Hybrid (${formatExposureSeconds(caps.maxExposureUs / 1e6)} HW + Computational ${option.label})`,
        usesHardwareExposure: true,
        usesComputationalAccumulation: true,
        hardwareSupportedForSelection: true,
        targetDurationMs,
        isBulb: false,
      };
    }

    return {
      option,
      method: 'hardware_unsupported_auto',
      badge: 'LIMIT',
      detailLabel: `Min HW shutter is ${formatExposureSeconds(caps.minExposureUs / 1e6)}`,
      usesHardwareExposure: true,
      usesComputationalAccumulation: false,
      hardwareSupportedForSelection: false,
      targetDurationMs,
      isBulb: false,
    };
  }

  if (isBulb || option.isSlowShutter) {
    const hybrid = hwManualReady;
    return {
      option,
      method: hybrid ? 'hybrid' : 'computational',
      badge: hybrid ? 'HW+COMP' : 'COMP',
      detailLabel: isBulb
        ? `${hybrid ? 'Hybrid' : 'Computational'} Bulb (Manual Stop)`
        : `Computational ${option.label} (Aligned Frame Integration)`,
      usesHardwareExposure: hybrid,
      usesComputationalAccumulation: true,
      hardwareSupportedForSelection: hybrid,
      targetDurationMs,
      isBulb,
    };
  }

  return {
    option,
    method: 'hardware_unsupported_auto',
    badge: 'NO HW',
    detailLabel:
      caps.sourceType === 'webcam'
        ? 'Camera API lacks manual shutter speed — sensor auto used'
        : 'Fast manual shutter requires live camera hardware',
    usesHardwareExposure: false,
    usesComputationalAccumulation: false,
    hardwareSupportedForSelection: false,
    targetDurationMs: 0,
    isBulb: false,
  };
}

/**
 * Full-resolution Computational Long Exposure Engine:
 * - Samples unique frames without duplicate-frame weighting
 * - Optional coarse-to-fine 2D translational frame alignment to counter handheld shake
 * - Dual-path accumulation:
 *     1. Mean frame integration (smooth motion blur + sqrt(N) noise suppression)
 *     2. Specular peak light-trail envelope (preserves headlights, neon, sparklers)
 *     3. Noise-free multi-frame low-light photon gain + Filmic highlight protection
 */
export class LongExposureAccumulator {
  width = 0;
  height = 0;
  frameCount = 0;
  alignedCount = 0;
  baseLum = 128;
  blendMode: LongExposureBlendMode = 'balanced';
  alignFrames = true;

  private accR: Float32Array | null = null;
  private accG: Float32Array | null = null;
  private accB: Float32Array | null = null;
  private peakR: Float32Array | null = null;
  private peakG: Float32Array | null = null;
  private peakB: Float32Array | null = null;

  private refThumb: Float32Array | null = null;
  private curThumb: Float32Array | null = null;
  private readonly thumbW = 36;
  private readonly thumbH = 36;

  private outputCanvas: HTMLCanvasElement | null = null;
  private outputImgData: ImageData | null = null;

  start(
    width: number,
    height: number,
    blendMode: LongExposureBlendMode,
    alignFrames: boolean
  ) {
    this.width = Math.max(16, Math.round(width));
    this.height = Math.max(16, Math.round(height));
    const total = this.width * this.height;
    this.frameCount = 0;
    this.alignedCount = 0;
    this.baseLum = 128;
    this.blendMode = blendMode;
    this.alignFrames = alignFrames;

    this.accR = new Float32Array(total);
    this.accG = new Float32Array(total);
    this.accB = new Float32Array(total);
    this.peakR = new Float32Array(total);
    this.peakG = new Float32Array(total);
    this.peakB = new Float32Array(total);
    this.refThumb = new Float32Array(this.thumbW * this.thumbH);
    this.curThumb = new Float32Array(this.thumbW * this.thumbH);

    if (!this.outputCanvas) this.outputCanvas = document.createElement('canvas');
    this.outputCanvas.width = this.width;
    this.outputCanvas.height = this.height;
    const ctx = this.outputCanvas.getContext('2d', { willReadFrequently: true });
    this.outputImgData = ctx ? ctx.createImageData(this.width, this.height) : null;
  }

  private sampleThumb(rgba: Uint8ClampedArray, dst: Float32Array): number {
    const w = this.width;
    const h = this.height;
    const tw = this.thumbW;
    const th = this.thumbH;
    let sum = 0;
    for (let ty = 0; ty < th; ty++) {
      const sy = Math.min(h - 1, Math.floor(((ty + 0.5) / th) * h));
      for (let tx = 0; tx < tw; tx++) {
        const sx = Math.min(w - 1, Math.floor(((tx + 0.5) / tw) * w));
        const i = (sy * w + sx) * 4;
        const l = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
        dst[ty * tw + tx] = l;
        sum += l;
      }
    }
    return sum / (tw * th);
  }

  private estimateShift(ref: Float32Array, cur: Float32Array): { dx: number; dy: number } {
    const tw = this.thumbW;
    const th = this.thumbH;
    const margin = 4;
    const computeSad = (ox: number, oy: number) => {
      let sad = 0;
      let n = 0;
      for (let y = margin; y < th - margin; y++) {
        for (let x = margin; x < tw - margin; x++) {
          sad += Math.abs(ref[y * tw + x] - cur[(y + oy) * tw + (x + ox)]);
          n++;
        }
      }
      return sad / Math.max(1, n);
    };

    const zeroSad = computeSad(0, 0);
    if (zeroSad < 1.2) return { dx: 0, dy: 0 };

    let bestCoarseX = 0;
    let bestCoarseY = 0;
    let bestCoarseSad = zeroSad;
    for (let oy = -4; oy <= 4; oy += 2) {
      for (let ox = -4; ox <= 4; ox += 2) {
        if (ox === 0 && oy === 0) continue;
        const sad = computeSad(ox, oy) * (1 + Math.hypot(ox, oy) * 0.012);
        if (sad < bestCoarseSad) {
          bestCoarseSad = sad;
          bestCoarseX = ox;
          bestCoarseY = oy;
        }
      }
    }

    let bestX = bestCoarseX;
    let bestY = bestCoarseY;
    let bestSad = bestCoarseSad;
    for (let oy = bestCoarseY - 1; oy <= bestCoarseY + 1; oy++) {
      for (let ox = bestCoarseX - 1; ox <= bestCoarseX + 1; ox++) {
        if (Math.abs(ox) > margin || Math.abs(oy) > margin) continue;
        const sad = computeSad(ox, oy) * (1 + Math.hypot(ox, oy) * 0.012);
        if (sad < bestSad) {
          bestSad = sad;
          bestX = ox;
          bestY = oy;
        }
      }
    }

    // Only apply alignment if it reduces mismatch significantly (prevents dragging static lock onto moving subjects)
    if ((bestX !== 0 || bestY !== 0) && bestSad < zeroSad * 0.88) {
      const fullDx = Math.max(-18, Math.min(18, Math.round((bestX / tw) * this.width)));
      const fullDy = Math.max(-18, Math.min(18, Math.round((bestY / th) * this.height)));
      return { dx: fullDx, dy: fullDy };
    }
    return { dx: 0, dy: 0 };
  }

  pushFrame(rgba: Uint8ClampedArray): boolean {
    if (!this.accR || !this.accG || !this.accB || !this.peakR || !this.peakG || !this.peakB) {
      return false;
    }
    const w = this.width;
    const h = this.height;
    const total = w * h;
    if (rgba.length < total * 4) return false;

    const thumbTarget = this.frameCount === 0 ? this.refThumb! : this.curThumb!;
    const frameMeanLum = this.sampleThumb(rgba, thumbTarget);

    // Reject dropped / black glitch frames once exposure has already started
    if (this.frameCount > 0 && frameMeanLum < 1.2 && this.baseLum > 10) {
      return false;
    }

    let dx = 0;
    let dy = 0;
    if (this.frameCount === 0) {
      this.baseLum = frameMeanLum;
    } else if (this.alignFrames && this.refThumb && this.curThumb) {
      const shift = this.estimateShift(this.refThumb, this.curThumb);
      dx = shift.dx;
      dy = shift.dy;
      if (dx !== 0 || dy !== 0) this.alignedCount++;
    }

    const invN = 1 / Math.max(1, this.frameCount);
    const isLightTrailsMode = this.blendMode === 'light_trails';
    const trailThresholdFloor = isLightTrailsMode ? 128 : 158;
    const trailDelta = isLightTrailsMode ? 20 : 34;

    if (dx === 0 && dy === 0) {
      for (let p = 0, i = 0; p < total; p++, i += 4) {
        const r = rgba[i];
        const g = rgba[i + 1];
        const b = rgba[i + 2];
        this.accR[p] += r;
        this.accG[p] += g;
        this.accB[p] += b;

        if (this.frameCount === 0) {
          this.peakR[p] = r;
          this.peakG[p] = g;
          this.peakB[p] = b;
        } else if (this.blendMode !== 'motion_blur') {
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const avgLum =
            (0.2126 * this.accR[p] + 0.7152 * this.accG[p] + 0.0722 * this.accB[p]) * invN;
          const thresh = Math.max(trailThresholdFloor, avgLum + trailDelta);
          if (lum >= thresh) {
            if (r > this.peakR[p]) this.peakR[p] = r;
            if (g > this.peakG[p]) this.peakG[p] = g;
            if (b > this.peakB[p]) this.peakB[p] = b;
          }
        }
      }
    } else {
      for (let y = 0; y < h; y++) {
        const sy = Math.max(0, Math.min(h - 1, y + dy));
        const srcRow = sy * w;
        const dstRow = y * w;
        for (let x = 0; x < w; x++) {
          const sx = Math.max(0, Math.min(w - 1, x + dx));
          const p = dstRow + x;
          const i = (srcRow + sx) * 4;
          const r = rgba[i];
          const g = rgba[i + 1];
          const b = rgba[i + 2];
          this.accR[p] += r;
          this.accG[p] += g;
          this.accB[p] += b;

          if (this.blendMode !== 'motion_blur') {
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            const avgLum =
              (0.2126 * this.accR[p] + 0.7152 * this.accG[p] + 0.0722 * this.accB[p]) * invN;
            const thresh = Math.max(trailThresholdFloor, avgLum + trailDelta);
            if (lum >= thresh) {
              if (r > this.peakR[p]) this.peakR[p] = r;
              if (g > this.peakG[p]) this.peakG[p] = g;
              if (b > this.peakB[p]) this.peakB[p] = b;
            }
          }
        }
      }
    }

    this.frameCount++;
    return true;
  }

  renderComposite(dstRgba: Uint8ClampedArray, elapsedMs: number) {
    if (!this.accR || !this.accG || !this.accB || !this.peakR || !this.peakG || !this.peakB) return;
    const count = Math.max(1, this.frameCount);
    const invCount = 1 / count;
    const total = this.width * this.height;
    if (dstRgba.length < total * 4) return;

    // Noise-free low-light multi-frame photon gain
    const elapsedSec = Math.max(0, Math.min(12, elapsedMs / 1000));
    let lowLightGain = 1.0;
    if (this.baseLum < 105 && elapsedSec >= 0.2 && count >= 3) {
      const darkness = Math.max(0, Math.min(1, (105 - this.baseLum) / 85));
      const stops = Math.log2(1 + elapsedSec * 1.4);
      lowLightGain = 1 + darkness * Math.min(0.85, stops * 0.22);
    }

    const trailWeight =
      this.blendMode === 'motion_blur' ? 0 : this.blendMode === 'light_trails' ? 0.96 : 0.78;

    const compressHi = (v: number): number => {
      if (v <= 215) return v < 0 ? 0 : v;
      // Soft filmic highlight shoulder above 215 so glowing trails don't clip flat
      const excess = v - 215;
      return Math.min(255, 215 + (excess * 40) / (excess + 40));
    };

    for (let p = 0, i = 0; p < total; p++, i += 4) {
      const mr = this.accR[p] * invCount * lowLightGain;
      const mg = this.accG[p] * invCount * lowLightGain;
      const mb = this.accB[p] * invCount * lowLightGain;

      let r = mr;
      let g = mg;
      let b = mb;

      if (trailWeight > 0) {
        const er = Math.max(0, this.peakR[p] - mr);
        const eg = Math.max(0, this.peakG[p] - mg);
        const eb = Math.max(0, this.peakB[p] - mb);
        r = mr + er * trailWeight * (1 - Math.min(1, mr / 255) * 0.28);
        g = mg + eg * trailWeight * (1 - Math.min(1, mg / 255) * 0.28);
        b = mb + eb * trailWeight * (1 - Math.min(1, mb / 255) * 0.28);
      }

      dstRgba[i] = compressHi(r);
      dstRgba[i + 1] = compressHi(g);
      dstRgba[i + 2] = compressHi(b);
      dstRgba[i + 3] = 255;
    }
  }

  finishToCanvas(elapsedMs: number): HTMLCanvasElement | null {
    if (!this.outputCanvas || !this.outputImgData || this.frameCount <= 0) return null;
    this.renderComposite(this.outputImgData.data, elapsedMs);
    const ctx = this.outputCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.putImageData(this.outputImgData, 0, 0);
    return this.outputCanvas;
  }

  reset() {
    this.accR = null;
    this.accG = null;
    this.accB = null;
    this.peakR = null;
    this.peakG = null;
    this.peakB = null;
    this.refThumb = null;
    this.curThumb = null;
    this.frameCount = 0;
    this.alignedCount = 0;
  }
}

// CRC-32 lookup table for injecting standard PNG tEXt metadata chunks
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildPngTextChunk(keyword: string, text: string): Uint8Array {
  const enc = new TextEncoder();
  const keyBytes = enc.encode(keyword.slice(0, 79));
  const valBytes = enc.encode(text);
  const dataLen = keyBytes.length + 1 + valBytes.length;
  const chunk = new Uint8Array(12 + dataLen);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, dataLen, false);
  chunk[4] = 0x74; // t
  chunk[5] = 0x45; // E
  chunk[6] = 0x58; // X
  chunk[7] = 0x74; // t
  chunk.set(keyBytes, 8);
  chunk[8 + keyBytes.length] = 0; // null separator
  chunk.set(valBytes, 8 + keyBytes.length + 1);
  const crcVal = crc32(chunk.subarray(4, 8 + dataLen));
  view.setUint32(8 + dataLen, crcVal, false);
  return chunk;
}

export async function injectPngExposureMetadata(
  blob: Blob,
  meta: CaptureExposureMeta
): Promise<Blob> {
  try {
    if (blob.type && blob.type !== 'image/png') return blob;
    const buf = new Uint8Array(await blob.arrayBuffer());
    // Verify PNG signature and locate IEND chunk (last 12 bytes for standard PNG, scan cleanly to be safe)
    if (buf.length < 33 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
      return blob;
    }
    let pos = 8;
    let iendOffset = -1;
    const view = new DataView(buf.buffer);
    while (pos + 12 <= buf.length) {
      const len = view.getUint32(pos, false);
      const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]);
      if (type === 'IEND') {
        iendOffset = pos;
        break;
      }
      pos += 12 + len;
    }
    if (iendOffset < 8) return blob;

    const entries: [string, string][] = [
      ['ExposureTime', meta.shutterSec !== null ? `${meta.shutterSec}s` : meta.shutterLabel],
      ['ShutterSpeed', meta.shutterLabel],
      ['ExposureMode', meta.methodLabel],
      ['ISOSpeedRatings', String(Math.round(meta.iso))],
      ['ExposureBiasValue', `${meta.ev >= 0 ? '+' : ''}${meta.ev.toFixed(1)} EV`],
    ];
    if (typeof meta.aeLocked === 'boolean') {
      entries.push(['ExposureLock', meta.aeLocked ? 'Locked' : 'Auto']);
    }
    if (meta.hardwareEvApplied !== undefined && meta.hardwareEvApplied !== null) {
      entries.push(['HardwareEV', `${meta.hardwareEvApplied >= 0 ? '+' : ''}${meta.hardwareEvApplied.toFixed(2)} EV`]);
    }
    if (meta.framesAccumulated && meta.framesAccumulated > 1) {
      entries.push(['AccumulatedFrames', String(meta.framesAccumulated)]);
    }
    if (meta.hardwareExposureAppliedUs) {
      entries.push(['HardwareExposureUs', String(Math.round(meta.hardwareExposureAppliedUs))]);
    }

    const chunks = entries.map(([k, v]) => buildPngTextChunk(k, v));
    const extraLen = chunks.reduce((acc, c) => acc + c.length, 0);
    const out = new Uint8Array(buf.length + extraLen);
    out.set(buf.subarray(0, iendOffset), 0);
    let cursor = iendOffset;
    for (const c of chunks) {
      out.set(c, cursor);
      cursor += c.length;
    }
    out.set(buf.subarray(iendOffset), cursor);
    return new Blob([out], { type: 'image/png' });
  } catch {
    return blob;
  }
}
