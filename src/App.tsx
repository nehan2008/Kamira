/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lock, RotateCcw, Settings, Unlock } from 'lucide-react';
import {
  ASPECT_RATIOS,
  CAMERA_PRESETS,
  CameraExposureCapabilities,
  CameraPresetCategory,
  CameraPresetDefinition,
  CaptureExposureMeta,
  CaptureItem,
  ColorState,
  computeGrainFromIso,
  createDefaultCameraExposureCapabilities,
  createDefaultColorState,
  createDefaultDetailState,
  createDefaultFxState,
  createDefaultLightState,
  createDefaultProState,
  DetailState,
  FILTER_CATALOG,
  FxState,
  LightState,
  ProState,
  RetroShiftProfile,
  SHUTTER_SPEEDS,
  ShutterSpeedId,
  UNIQUE_EFFECTS,
  UniqueEffectId,
  WB_PRESETS,
} from './types/camera';
import {
  applyPhotographicStyle,
  applyPhotographicStyleInPlace,
  applyRetroShiftPixelPass,
  applyStudioGradingAndDetail,
} from './engine/colorAndGrading';
import {
  applyCinemaProPreEffects,
  applyPostOverlaysAndCinemaFx,
  ComputationalBuffers,
  fuseFocusStackImageData,
  renderAnalogViewfinderAndGuides,
  renderAsciiAndBrailleModes,
  renderVisualModes,
} from './engine/filtersAndViewfinder';
import {
  applyHardwareExposureCompensation,
  applyHardwareShutterConstraint,
  ExposurePlan,
  findShutterOption,
  formatEvValue,
  getEffectiveEvRange,
  injectPngExposureMetadata,
  LongExposureAccumulator,
  probeCameraExposureCapabilities,
  quantizeEvForHardware,
  resetHardwareExposure,
  resolveExposurePlan,
} from './engine/longExposure';
import {
  drawLiveHistogram,
  PanoramaStitcher,
  renderFocusPeakingAndZebras,
} from './engine/cinemaScopes';
import { detectPupils } from './engine/demoPortrait';
import {
  center,
  clamp,
  FaceTracker,
  PinchZoom,
  Point2D,
  SubjectLock,
  Track,
  VirtualCamera,
} from './engine/faceTrackMath';
import { MediaPipeTrackers } from './engine/mediapipeTrackers';
import { triggerHaptic } from './engine/haptics';
import { CameraTopBar, FlashMode } from './components/CameraTopBar';
import { OfflineIndicator } from './components/PWAInstallButton';
import { BottomShutterBar, CameraDialMode } from './components/BottomShutterBar';
import { DarkroomDrawer, DarkroomTab } from './components/DarkroomDrawer';
import { OpticsDrawer } from './components/OpticsDrawer';
import { PresetsDrawer } from './components/PresetsDrawer';
import { FilterCarousel } from './components/FilterCarousel';
import { GalleryModal } from './components/GalleryModal';
import { ZoomControlBar } from './components/ZoomControlBar';
import { TimedBurstSettingsSheet } from './components/TimedBurstSettingsSheet';
import {
  TimedBurstCompleteModal,
  TimedBurstGeneratingModal,
  TimedBurstLiveHud,
  TimedBurstRecoveryDialog,
  TimedBurstStopDialog,
} from './components/TimedBurstOverlays';
import {
  buildFrameFilename,
  buildFrameStorageKey,
  computeSegmentFrameTargetMs,
  deletePersistedTimedBurstVideo,
  deleteSessionFramesAndSession,
  formatTimedBurstFilename,
  getNextTimedBurstSequenceNumber,
  listPersistedTimedBurstVideos,
  listRecoverableSessions,
  listSessionFrames,
  loadTimedBurstConfig,
  PersistedTimedBurstVideo,
  saveBurstFrame,
  savePersistedTimedBurstVideo,
  saveSessionRecord,
  saveTimedBurstConfig,
  TimedBurstConfig,
  TimedBurstSession,
  TimedBurstStatus,
} from './engine/timedBurstStorage';
import {
  encodeTimedBurstFramesToVideo,
  TimedBurstCancelledError,
  TimedBurstEncodeProgress,
} from './engine/timedBurstEncoder';

const STORAGE_KEY = 'ascii_cam_vintage_v5';
const CUSTOM_PRESETS_KEY = 'ascii_cam_custom_presets_v1';
const MATRIX_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ#$%*+=-';

export default function App() {
  // Primary React UI state (synced to mutable engine ref for 60fps lock-free loop)
  const [mode, setMode] = useState<string>('super8');
  const [styleId, setStyleId] = useState<string>('standard');
  const [wbPreset, setWbPreset] = useState<string>('auto');
  const [cameraStatus, setCameraStatus] = useState<
    'starting' | 'active' | 'denied' | 'unavailable' | 'error' | 'photo'
  >('starting');
  const cameraActive = cameraStatus === 'active';
  const cameraStatusRef = useRef(cameraStatus);
  cameraStatusRef.current = cameraStatus;
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  const [captureKind, setCaptureKind] = useState<'photo' | 'video'>('photo');
  const [dialMode, setDialMode] = useState<CameraDialMode>('photo');
  const [flashMode, setFlashMode] = useState<FlashMode>('off');
  const [hdrEnabled, setHdrEnabled] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);

  const [light, setLight] = useState<LightState>(createDefaultLightState);
  const [color, setColor] = useState<ColorState>(createDefaultColorState);
  const [detail, setDetail] = useState<DetailState>(createDefaultDetailState);
  const [fx, setFx] = useState<FxState>(createDefaultFxState);
  const [pro, setPro] = useState<ProState>(createDefaultProState);
  const [studio, setStudio] = useState({
    wbKelvin: 5500,
    wbTint: 0,
    density: 124,
    contrast: 1.25,
    noiseGate: 0.06,
    gazeRange: 1.0,
    blinkRate: 1.0,
    autoGlance: true,
    followCursor: false,
    matrixMode: 'auto' as 'auto' | 'on' | 'off',
  });

  const [activeDrawer, setActiveDrawer] = useState<'none' | 'darkroom' | 'optics' | 'presets'>('none');
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [customPresets, setCustomPresets] = useState<CameraPresetDefinition[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map((p: CameraPresetDefinition) => ({
            ...p,
            mode: FILTER_CATALOG.some((f) => f.id === p.mode) ? p.mode : 'original',
          }));
        }
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [filterCarouselOpen, setFilterCarouselOpen] = useState<boolean>(false);
  const [darkroomTab, setDarkroomTab] = useState<DarkroomTab>('filters');
  const [darkroomTabNonce, setDarkroomTabNonce] = useState<number>(0);
  const [focusHudVisible, setFocusHudVisible] = useState<boolean>(false);
  const [galleryOpen, setGalleryOpen] = useState<boolean>(false);
  const [captures, setCaptures] = useState<CaptureItem[]>([]);
  const [toastMsg, setToastMsg] = useState<string>('');
  const [captureFlash, setCaptureFlash] = useState<{
    nonce: number;
    variant: 'photo' | 'video-start' | 'video-stop' | 'burst';
  } | null>(null);
  const [retinaFlashActive, setRetinaFlashActive] = useState<boolean>(false);
  const [countdownVal, setCountdownVal] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<boolean>(false);
  const [leActive, setLeActive] = useState<boolean>(false);
  const [leProgress, setLeProgress] = useState<{
    pct: number;
    label: string;
    badge: string;
    isBulb: boolean;
    frames: number;
  }>({ pct: 0, label: '0.0s', badge: 'COMP', isBulb: false, frames: 0 });
  const [shutterStripOpen, setShutterStripOpen] = useState<boolean>(false);
  const [exposureCaps, setExposureCaps] = useState<CameraExposureCapabilities>(() =>
    createDefaultCameraExposureCapabilities('image')
  );
  const [cameraEv, setCameraEv] = useState<number>(0);
  const [aeLocked, setAeLocked] = useState<boolean>(false);
  const [exposureStatus, setExposureStatus] = useState<{
    error: string | null;
    hardwareAppliedEv: number | null;
    hardwareMode: string | null;
  }>({ error: null, hardwareAppliedEv: null, hardwareMode: null });
  const [hwZoomSupported, setHwZoomSupported] = useState<boolean>(false);
  const [hwZoomBounds, setHwZoomBounds] = useState<{ supported: boolean; min: number; max: number }>({
    supported: false,
    min: 1,
    max: 1,
  });
  const [liveZoom, setLiveZoom] = useState<number>(() => pro.zoom);
  const [pinchGestureActive, setPinchGestureActive] = useState<boolean>(false);
  const [panoActive, setPanoActive] = useState<boolean>(false);
  const [panoStatus, setPanoStatus] = useState<{ slices: number; pct: number }>({ slices: 0, pct: 0 });
  const [tlFramesCount, setTlFramesCount] = useState<number>(0);

  // Timed Burst mode state
  const [tbConfig, setTbConfig] = useState<TimedBurstConfig>(() => loadTimedBurstConfig());
  const [tbSettingsOpen, setTbSettingsOpen] = useState<boolean>(false);
  const [tbStatus, setTbStatus] = useState<TimedBurstStatus>('idle');
  const [tbCountdown, setTbCountdown] = useState<number | null>(null);
  const [tbCapturedCount, setTbCapturedCount] = useState<number>(0);
  const [tbTargetFrames, setTbTargetFrames] = useState<number | null>(null);
  const [tbNextFrameInSec, setTbNextFrameInSec] = useState<number>(0);
  const [tbElapsedSec, setTbElapsedSec] = useState<number>(0);
  const [tbStopDialogOpen, setTbStopDialogOpen] = useState<boolean>(false);
  const [tbRecoverSession, setTbRecoverSession] = useState<TimedBurstSession | null>(null);
  const [tbGeneratingOpen, setTbGeneratingOpen] = useState<boolean>(false);
  const [tbEncodeProgress, setTbEncodeProgress] = useState<TimedBurstEncodeProgress>({
    processedFrames: 0,
    totalFrames: 0,
    percent: 0,
    estimatedRemainingSec: null,
    statusText: 'Preparing encoder...',
  });
  const [tbEncodeError, setTbEncodeError] = useState<string | null>(null);
  const [tbCompletedVideo, setTbCompletedVideo] = useState<PersistedTimedBurstVideo | null>(null);
  const [tbCompletedUrl, setTbCompletedUrl] = useState<string | null>(null);

  // Live face-tracking, auto-framing, pinch-zoom & debug state
  const [autoFrameEnabled, setAutoFrameEnabled] = useState<boolean>(true);
  const [debugOverlay, setDebugOverlay] = useState<boolean>(false);
  const [camErrorMsg, setCamErrorMsg] = useState<string | null>(null);
  const [modelStatus, setModelStatus] = useState<{
    loading: boolean;
    error: string | null;
    handWarning: string | null;
    variant: 'full-range' | 'short-range' | null;
  }>({ loading: false, error: null, handWarning: null, variant: null });
  const [trackingHud, setTrackingHud] = useState<{
    locked: boolean;
    lockId: number | null;
    lost: number;
    tracksCount: number;
    handSeen: boolean;
    pinchEngaged: boolean;
    zoom: number;
    fps: number;
  }>({
    locked: false,
    lockId: null,
    lost: 0,
    tracksCount: 0,
    handSeen: false,
    pinchEngaged: false,
    zoom: 1.0,
    fps: 0,
  });

  // Refs for DOM & offscreen rendering buffers
  const stageRef = useRef<HTMLDivElement | null>(null);
  const hudRef = useRef<HTMLDivElement | null>(null);
  const outCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const histCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const panoPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const srcCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const effCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const recCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const leSampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lePreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workImgRef = useRef<ImageData | null>(null);
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timelapseTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timelapseFramesRef = useRef<HTMLCanvasElement[]>([]);
  const panoStitcherRef = useRef<PanoramaStitcher>(new PanoramaStitcher());
  const panoLastFeedRef = useRef<number>(0);
  const panoFinishRef = useRef<(() => void) | null>(null);
  const histLastDrawRef = useRef<number>(0);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const captureFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const captureFlashNonceRef = useRef<number>(0);
  const capturingFlashRef = useRef<boolean>(false);
  const leAccumulatorRef = useRef<LongExposureAccumulator>(new LongExposureAccumulator());
  const lePlanRef = useRef<ExposurePlan | null>(null);
  const leLastSampleTimeRef = useRef<number>(0);
  const leLastVideoTimeRef = useRef<number>(-1);
  const leLastProgressUiRef = useRef<number>(0);
  const leFinalizingRef = useRef<boolean>(false);
  const leFinalizeRef = useRef<(() => void) | null>(null);
  const hwExposureAppliedUsRef = useRef<number | null>(null);
  const cameraEvRef = useRef<number>(0);
  const aeLockedRef = useRef<boolean>(false);
  const exposureQueueRef = useRef<{
    inFlight: boolean;
    pending: { ev: number; aeLocked: boolean; manualShutterLocked: boolean } | null;
  }>({ inFlight: false, pending: null });
  const zoomQueueRef = useRef<{
    inFlight: boolean;
    pending: number | null;
    lastApplied: number | null;
    nextAllowedAt: number;
    trailingTimer: ReturnType<typeof setTimeout> | null;
  }>({ inFlight: false, pending: null, lastApplied: null, nextAllowedAt: 0, trailingTimer: null });
  const zoomListenersRef = useRef<Set<(zoom: number, continuous: boolean) => void>>(new Set());
  const lastNotifiedVcamZoomRef = useRef<number>(1.0);
  const lastCanvasLayoutRef = useRef<{ cssW: number; cssH: number; bufW: number; bufH: number }>({
    cssW: 0,
    cssH: 0,
    bufW: 0,
    bufH: 0,
  });
  const lastAppliedCinemaFpsRef = useRef<number | null>(null);
  const cinemaApplyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveZoomRef = useRef<number>(pro.zoom);
  const liveZoomActiveRef = useRef<boolean>(false);
  const pinchTouchRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    lastZoom: number;
  }>({ active: false, startDist: 0, startZoom: 1.0, lastZoom: 1.0 });
  const pinchSuppressClickUntilRef = useRef<number>(0);
  const mpTrackersRef = useRef<MediaPipeTrackers | null>(null);
  const hasRequestedInitialCamRef = useRef<boolean>(false);
  const camStartSeqRef = useRef<number>(0);
  const wasAutoPausedForBgRef = useRef<boolean>(false);
  const tbSessionRef = useRef<TimedBurstSession | null>(null);
  const tbConfigRef = useRef<TimedBurstConfig>(tbConfig);
  tbConfigRef.current = tbConfig;
  const tbStatusRef = useRef<TimedBurstStatus>('idle');
  tbStatusRef.current = tbStatus;
  const tbTickerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tbCountdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tbAbortEncodeRef = useRef<boolean>(false);
  const tbWakeLockRef = useRef<{ release?: () => Promise<void> } | null>(null);
  const tbCapturingFrameRef = useRef<boolean>(false);
  const tbSegmentStartMsRef = useRef<number>(0);
  const tbSegmentFramesRef = useRef<number>(0);
  const tbBaseElapsedMsRef = useRef<number>(0);
  const tbEncodeSessionRef = useRef<TimedBurstSession | null>(null);
  const faceTrackRef = useRef({
    tracker: new FaceTracker(15, 0.6),
    lock: new SubjectLock(150),
    vcam: new VirtualCamera(1280, 720, {
      smooth: 0.30,
      fill: 0.30,
      zoomMax: 3.5,
      zoomMin: 1.4,
      deadzone: 0.03,
      anchorY: 1.0,
      lead: 0.8,
    }),
    pinch: new PinchZoom(0.9, 3),
    tracks: [] as Track[],
    hand: null as Point2D[] | null,
    autoFrame: true,
    debugOverlay: false,
    lockEpoch: 0,
    lastLockMissed: false,
    lastHandSeenAt: 0,
    lastVideoTime: -1,
    lastDetectAt: 0,
    lastHudSyncAt: 0,
    holdFrames: 30,
  });

  // Mutable 60fps engine state mirror
  const engineRef = useRef({
    inputType: 'idle' as 'idle' | 'image' | 'webcam',
    facingMode: 'user' as 'user' | 'environment',
    hardwareZoom: { supported: false, min: 1, max: 1, step: 0.1 },
    hardwareTorch: { supported: false },
    exposureCaps: createDefaultCameraExposureCapabilities('image'),
    mode: 'super8',
    style: 'standard',
    light: createDefaultLightState(),
    color: createDefaultColorState(),
    detail: createDefaultDetailState(),
    fx: createDefaultFxState(),
    pro: createDefaultProState(),
    studio: {
      wbKelvin: 5500,
      wbTint: 0,
      density: 124,
      contrast: 1.25,
      noiseGate: 0.06,
      gazeRange: 1.0,
      blinkRate: 1.0,
      autoGlance: true,
      followCursor: false,
      matrixMode: 'auto' as 'auto' | 'on' | 'off',
    },
    isRecording: false,
    dialMode: 'photo' as CameraDialMode,
    flashMode: 'off' as FlashMode,
    hdrEnabled: false,
    cameraEv: 0,
    aeLocked: false,
    avgSceneLum: 120,
    eyes: {
      lx: 0.41,
      ly: 0.42,
      rx: 0.59,
      ry: 0.42,
      radius: 0.068,
      gazeX: 0,
      gazeY: 0,
      targetX: 0,
      targetY: 0,
      cursorX: 0,
      cursorY: 0,
      nextGlanceAt: 0,
      blink: 0,
      nextBlinkAt: 2200,
      blinkStart: 0,
      blinking: false,
    },
    computational: {
      mtR: null,
      mtG: null,
      mtB: null,
      prevGray: null,
      leActive: false,
      leStart: 0,
      leDurationMs: 2000,
      leFrames: 0,
      ltR: null,
      ltG: null,
      ltB: null,
    } as ComputationalBuffers,
    leIsBulb: false,
    leHardwareWaitOnly: false,
    matrix: {
      activeType: 'idle' as 'idle' | 'cascade' | 'stream',
      drops: [] as { y: number; speed: number; len: number }[],
      cols: 0,
    },
    motionRing: [] as string[],
    lastRingSample: 0,
    postBurst: null as { captureId: number; remaining: number; lastTick: number } | null,
    focusCrop: {
      sourceX: 0.5,
      sourceY: 0.44,
      anchorX: 0.5,
      anchorY: 0.44,
      lastCropX: 0,
      lastCropY: 0,
      lastCropW: 640,
      lastCropH: 800,
      lastBaseX: 0,
      lastBaseY: 0,
      lastBaseW: 640,
      lastBaseH: 800,
      lastMirrored: false,
      effectiveFocus: { x: 0.5, y: 0.44 },
    },
    fpsFrames: 0,
    fpsLastTime: performance.now(),
    lastFps: 60,
    lastFrameTime: performance.now(),
    audioCtx: null as AudioContext | null,
  });
  const blobUrlsRef = useRef<Set<string>>(new Set());

  // Keep engineRef synchronized with React state
  useEffect(() => {
    engineRef.current.mode = mode;
    engineRef.current.style = styleId;
    engineRef.current.light = light;
    engineRef.current.color = color;
    engineRef.current.detail = detail;
    engineRef.current.fx = fx;
    engineRef.current.pro = liveZoomActiveRef.current
      ? { ...pro, zoom: liveZoomRef.current }
      : pro;
    engineRef.current.studio = studio;
    engineRef.current.isRecording = isRecording;
    engineRef.current.dialMode = dialMode;
    engineRef.current.facingMode = facingMode;
    engineRef.current.flashMode = flashMode;
    engineRef.current.hdrEnabled = hdrEnabled;
    engineRef.current.cameraEv = cameraEv;
    engineRef.current.aeLocked = aeLocked;
    cameraEvRef.current = cameraEv;
    aeLockedRef.current = aeLocked;
    faceTrackRef.current.autoFrame = autoFrameEnabled;
    faceTrackRef.current.debugOverlay = debugOverlay;
  }, [
    mode,
    styleId,
    light,
    color,
    detail,
    fx,
    pro,
    studio,
    isRecording,
    dialMode,
    facingMode,
    flashMode,
    hdrEnabled,
    autoFrameEnabled,
    debugOverlay,
  ]);

  useEffect(() => {
    if (!liveZoomActiveRef.current) {
      liveZoomRef.current = pro.zoom;
      setLiveZoom(pro.zoom);
    }
  }, [pro.zoom]);

  // Save key user preferences
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          mode,
          styleId,
          wbPreset,
          viewfinderStyle: pro.viewfinderStyle,
          retroShift: pro.retroShift,
          retroShiftIntensity: pro.retroShiftIntensity,
          isoGrain: pro.isoGrain,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [mode, styleId, wbPreset, pro.viewfinderStyle, pro.retroShift, pro.retroShiftIntensity, pro.isoGrain]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(customPresets));
    } catch {
      // ignore storage errors
    }
  }, [customPresets]);

  const addCapture = useCallback((item: CaptureItem) => {
    if (item.primaryUrl.startsWith('blob:')) {
      blobUrlsRef.current.add(item.primaryUrl);
    }
    setCaptures((prev) => {
      const next = [item, ...prev];
      if (next.length > 20) {
        const evicted = next.slice(20);
        for (const old of evicted) {
          if (old.primaryUrl.startsWith('blob:')) {
            blobUrlsRef.current.delete(old.primaryUrl);
            URL.revokeObjectURL(old.primaryUrl);
          }
        }
        return next.slice(0, 20);
      }
      return next;
    });
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 2300);
  }, []);

  const triggerCaptureFlash = useCallback(
    (variant: 'photo' | 'video-start' | 'video-stop' | 'burst') => {
      if (captureFlashTimerRef.current) {
        clearTimeout(captureFlashTimerRef.current);
      }
      const nextNonce = captureFlashNonceRef.current + 1;
      captureFlashNonceRef.current = nextNonce;
      setCaptureFlash({ nonce: nextNonce, variant });
      captureFlashTimerRef.current = setTimeout(() => {
        setCaptureFlash((cur) => (cur?.nonce === nextNonce ? null : cur));
      }, 380);
    },
    []
  );

  const playBeep = useCallback((freq = 880, dur = 0.08, vol = 0.07) => {
    try {
      const eng = engineRef.current;
      if (!eng.audioCtx) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AC) eng.audioCtx = new AC();
      }
      if (!eng.audioCtx) return;
      if (eng.audioCtx.state === 'suspended') eng.audioCtx.resume();
      const ctx = eng.audioCtx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    } catch {
      // ignore audio context restrictions
    }
  }, []);

  const triggerMatrix = useCallback((preferred: 'cascade' | 'stream') => {
    const eng = engineRef.current;
    if (eng.studio.matrixMode === 'off') {
      eng.matrix.activeType = 'idle';
      return;
    }
    const type = eng.studio.matrixMode === 'on' ? 'stream' : preferred;
    const cols = Math.max(24, Math.floor((outCanvasRef.current?.width || 480) / 13));
    eng.matrix.cols = cols;
    eng.matrix.activeType = type;
    eng.matrix.drops = Array.from({ length: cols }, () => ({
      y: type === 'cascade' ? -Math.random() * 24 : Math.random() * 48,
      speed: 0.42 + Math.random() * 0.72,
      len: 7 + Math.floor(Math.random() * 14),
    }));
  }, []);

  const getSourceDims = useCallback(() => {
    const eng = engineRef.current;
    const vid = webcamVideoRef.current;
    if (eng.inputType === 'webcam' && vid && vid.readyState >= 2 && vid.videoWidth > 0) {
      return { sw: vid.videoWidth, sh: vid.videoHeight };
    }
    const sc = srcCanvasRef.current;
    return { sw: Math.max(16, sc?.width || 640), sh: Math.max(16, sc?.height || 800) };
  }, []);

  const getTargetAspect = useCallback((sw: number, sh: number, aspectRatio: string, activeMode: string) => {
    if (aspectRatio !== 'native' && ASPECT_RATIOS[aspectRatio]) {
      return ASPECT_RATIOS[aspectRatio]!;
    }
    if (activeMode === 'ps1') return 3 / 4;
    if (activeMode === 'vhs_wide') return 16 / 9;
    return sw / Math.max(1, sh);
  }, []);

  const syncCanvasDimensions = useCallback(() => {
    const stage = stageRef.current;
    const out = outCanvasRef.current;
    if (!stage || !out) return;
    const rect = stage.getBoundingClientRect();
    const hudH = hudRef.current ? hudRef.current.getBoundingClientRect().height : 64;
    const padX = rect.width < 640 ? 16 : 32;
    const padY = rect.height < 520 ? 14 : 26;
    const availW = Math.max(140, rect.width - padX);
    const availH = Math.max(140, rect.height - hudH - padY);

    const { sw, sh } = getSourceDims();
    const eng = engineRef.current;
    const targetAspect = getTargetAspect(sw, sh, eng.pro.aspectRatio, eng.mode);

    let cssW = availW;
    let cssH = cssW / targetAspect;
    if (cssH > availH) {
      cssH = availH;
      cssW = cssH * targetAspect;
    }
    cssW = Math.max(80, Math.floor(cssW));
    cssH = Math.max(80, Math.floor(cssH));

    const dpr = Math.min(1.75, window.devicePixelRatio || 1);
    const bufW = Math.max(80, Math.round(cssW * dpr));
    const bufH = Math.max(80, Math.round(cssH * dpr));

    const prevLayout = lastCanvasLayoutRef.current;
    if (
      prevLayout.cssW === cssW &&
      prevLayout.cssH === cssH &&
      prevLayout.bufW === bufW &&
      prevLayout.bufH === bufH &&
      out.width === bufW &&
      out.height === bufH
    ) {
      return;
    }
    prevLayout.cssW = cssW;
    prevLayout.cssH = cssH;
    prevLayout.bufW = bufW;
    prevLayout.bufH = bufH;

    out.style.width = `${cssW}px`;
    out.style.height = `${cssH}px`;
    if (out.width !== bufW || out.height !== bufH) {
      out.width = bufW;
      out.height = bufH;
    }
    if (recCanvasRef.current && (recCanvasRef.current.width !== bufW || recCanvasRef.current.height !== bufH)) {
      recCanvasRef.current.width = bufW;
      recCanvasRef.current.height = bufH;
    }
  }, [getSourceDims, getTargetAspect]);

  useEffect(() => {
    syncCanvasDimensions();
  }, [pro.aspectRatio, mode, cameraActive, activeDrawer, filterCarouselOpen, shutterStripOpen, dialMode, syncCanvasDimensions]);

  const setTrackTorch = useCallback(async (enabled: boolean): Promise<boolean> => {
    const stream = webcamStreamRef.current;
    if (!stream) return false;
    const track = stream.getVideoTracks()[0];
    if (!track?.applyConstraints) return false;
    try {
      await track.applyConstraints({
        advanced: [{ torch: enabled } as MediaTrackConstraintSet & { torch?: boolean }],
      });
      return true;
    } catch {
      return false;
    }
  }, []);

  const syncTrackingHudNow = useCallback(() => {
    const ft = faceTrackRef.current;
    const nextZoom = Number(ft.vcam.zoom.toFixed(1));
    setTrackingHud((prev) => {
      if (
        prev.locked === ft.lock.active &&
        prev.lockId === ft.lock.id &&
        prev.lost === ft.lock.lost &&
        prev.tracksCount === ft.tracks.length &&
        prev.pinchEngaged === ft.pinch.engaged
      ) {
        return prev;
      }
      return {
        locked: ft.lock.active,
        lockId: ft.lock.id,
        lost: ft.lock.lost,
        tracksCount: ft.tracks.length,
        handSeen: ft.hand !== null,
        pinchEngaged: ft.pinch.engaged,
        zoom: nextZoom,
        fps: engineRef.current.lastFps,
      };
    });
  }, []);

  const resetTrackingPipeline = useCallback(() => {
    const ft = faceTrackRef.current;
    ft.tracker.reset();
    ft.lock.clear();
    ft.pinch.reset();
    ft.vcam.user = 1.0;
    ft.vcam.base = 1.0;
    ft.tracks = [];
    ft.hand = null;
    ft.lockEpoch += 1;
    ft.lastLockMissed = false;
    ft.lastHandSeenAt = 0;
    ft.lastVideoTime = -1;
    ft.lastDetectAt = 0;
    mpTrackersRef.current?.invalidateStream();
    syncTrackingHudNow();
  }, [syncTrackingHudNow]);

  const ensureModelsLoaded = useCallback(async () => {
    if (!mpTrackersRef.current) {
      mpTrackersRef.current = new MediaPipeTrackers();
    }
    const mp = mpTrackersRef.current;
    mp.setCallbacks({
      onFaceResult: (dets) => {
        if (engineRef.current.inputType !== 'webcam') return;
        const ft = faceTrackRef.current;
        ft.tracks = ft.tracker.update(dets);
        if (ft.lock.active) {
          const matched = ft.lock.update(ft.tracks);
          ft.lastLockMissed = ft.lock.active && matched === null;
          if (!ft.lock.active) {
            ft.lockEpoch += 1;
            ft.hand = null;
            ft.pinch.reset();
            ft.vcam.user = 1.0;
            ft.lastLockMissed = false;
          }
        } else {
          ft.lastLockMissed = false;
        }
      },
      onHandResult: (hand, lockEpoch) => {
        const ft = faceTrackRef.current;
        if (!ft.lock.active || lockEpoch !== ft.lockEpoch || engineRef.current.inputType !== 'webcam') {
          return;
        }
        ft.hand = hand;
        if (hand !== null) {
          ft.lastHandSeenAt = performance.now();
        }
        const pinchFactor = ft.pinch.update(hand);
        if (pinchFactor !== 1.0) {
          ft.vcam.adjust(pinchFactor);
        }
      },
    });
    if (mp.status === 'ready') return;
    setModelStatus({ loading: true, error: null, handWarning: null, variant: mp.faceModelVariant });
    try {
      await mp.init();
      setModelStatus({
        loading: false,
        error: null,
        handWarning: mp.handErrorMessage,
        variant: mp.faceModelVariant,
      });
    } catch (err) {
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const msg = isOffline
        ? null
        : err instanceof Error
        ? err.message
        : 'Unable to initialize MediaPipe tracking models.';
      setModelStatus({
        loading: false,
        error: msg,
        handWarning: isOffline ? null : mp.handErrorMessage,
        variant: null,
      });
    }
  }, []);

  const flushExposureQueue = useCallback(async () => {
    const q = exposureQueueRef.current;
    if (q.inFlight) return;
    q.inFlight = true;
    try {
      while (q.pending) {
        const next = q.pending;
        q.pending = null;
        const stream = webcamStreamRef.current;
        const track = stream?.getVideoTracks()[0];
        const caps = engineRef.current.exposureCaps;
        const res = await applyHardwareExposureCompensation(
          track,
          next.ev,
          next.aeLocked,
          caps,
          next.manualShutterLocked
        );
        if (res.applied) {
          setExposureStatus({
            error: null,
            hardwareAppliedEv: res.appliedEv,
            hardwareMode: res.appliedMode,
          });
        } else {
          setExposureStatus((prev) => ({
            error: res.error,
            hardwareAppliedEv: res.appliedEv ?? prev.hardwareAppliedEv,
            hardwareMode: res.appliedMode ?? prev.hardwareMode,
          }));
          if (next.aeLocked && !res.aeLockedApplied) {
            aeLockedRef.current = false;
            engineRef.current.aeLocked = false;
            setAeLocked(false);
          }
        }
      }
    } finally {
      q.inFlight = false;
    }
  }, []);

  const scheduleHardwareExposureApply = useCallback(
    (nextEv: number, nextAeLocked: boolean) => {
      const caps = engineRef.current.exposureCaps;
      if (engineRef.current.inputType !== 'webcam' || !webcamStreamRef.current) {
        setExposureStatus({
          error: 'Camera feed required for hardware exposure control.',
          hardwareAppliedEv: null,
          hardwareMode: null,
        });
        return;
      }
      const range = getEffectiveEvRange(caps);
      if (!range.supported && !nextAeLocked) {
        setExposureStatus({
          error: 'Hardware EV compensation is not supported by this camera/browser.',
          hardwareAppliedEv: null,
          hardwareMode: caps.currentExposureMode,
        });
        return;
      }
      const manualShutterLocked =
        !nextAeLocked && engineRef.current.pro.longExposure.duration !== 'auto' && caps.exposureTimeSupported;
      exposureQueueRef.current.pending = {
        ev: nextEv,
        aeLocked: nextAeLocked,
        manualShutterLocked,
      };
      void flushExposureQueue();
    },
    [flushExposureQueue]
  );

  const handleChangeCameraEv = useCallback(
    (rawEv: number) => {
      const caps = engineRef.current.exposureCaps;
      const range = getEffectiveEvRange(caps);
      if (!range.supported) {
        setExposureStatus({
          error:
            engineRef.current.inputType === 'webcam'
              ? 'Hardware EV compensation is not supported by this camera/browser.'
              : 'Camera feed required to adjust hardware exposure.',
          hardwareAppliedEv: null,
          hardwareMode: caps.currentExposureMode,
        });
        return;
      }
      const quantized = quantizeEvForHardware(rawEv, caps);
      cameraEvRef.current = quantized;
      engineRef.current.cameraEv = quantized;
      setCameraEv(quantized);
      // Applying EV bias re-enables AE if AE was locked in manual mode so bias takes effect
      scheduleHardwareExposureApply(quantized, aeLockedRef.current);
    },
    [scheduleHardwareExposureApply]
  );

  const handleResetCameraEv = useCallback(() => {
    cameraEvRef.current = 0;
    engineRef.current.cameraEv = 0;
    aeLockedRef.current = false;
    engineRef.current.aeLocked = false;
    hwExposureAppliedUsRef.current = null;
    exposureQueueRef.current.pending = null;
    setCameraEv(0);
    setAeLocked(false);
    setPro((p) =>
      p.longExposure.duration === 'auto'
        ? p
        : { ...p, longExposure: { ...p.longExposure, duration: 'auto' } }
    );
    setLight((l) => (l.exposure === 0 ? l : { ...l, exposure: 0 }));

    const track = webcamStreamRef.current?.getVideoTracks()[0];
    const caps = engineRef.current.exposureCaps;
    if (engineRef.current.inputType === 'webcam' && track && track.readyState === 'live') {
      void resetHardwareExposure(track, caps).then((res) => {
        if (res.applied) {
          setExposureStatus({
            error: null,
            hardwareAppliedEv: res.appliedEv ?? 0,
            hardwareMode: res.appliedMode ?? 'continuous',
          });
          showToast('Auto Exposure restored (0.0 EV)');
        } else {
          setExposureStatus({
            error: null,
            hardwareAppliedEv: null,
            hardwareMode: res.appliedMode,
          });
          showToast('Auto Exposure restored');
        }
      });
    } else {
      setExposureStatus({ error: null, hardwareAppliedEv: null, hardwareMode: null });
      showToast('Exposure reset to Normal (0.0 EV)');
    }
  }, [showToast]);

  const handleToggleAeLock = useCallback(() => {
    const caps = engineRef.current.exposureCaps;
    if (engineRef.current.inputType !== 'webcam' || !webcamStreamRef.current) {
      showToast('Camera feed required to lock Auto Exposure');
      return;
    }
    if (!caps.exposureLockSupported) {
      setExposureStatus((prev) => ({
        ...prev,
        error: 'Exposure Lock (AE-L) is not supported by this camera/browser.',
      }));
      showToast('AE Lock unsupported on this camera');
      return;
    }
    const nextLocked = !aeLockedRef.current;
    aeLockedRef.current = nextLocked;
    engineRef.current.aeLocked = nextLocked;
    setAeLocked(nextLocked);
    scheduleHardwareExposureApply(cameraEvRef.current, nextLocked);
    showToast(nextLocked ? 'Exposure Locked (AE-L)' : 'Auto Exposure Resumed');
  }, [scheduleHardwareExposureApply, showToast]);

  const getAndroidBridge = useCallback(() => {
    return (
      window as unknown as {
        AndroidBridge?: {
          isNativeAndroid?: () => boolean;
          hasCameraHardware?: () => boolean;
          hasCameraPermission?: () => boolean;
          prepareCameraRetry?: () => void;
          openAppSettings?: () => void;
          saveMedia?: (base64: string, name: string, mime: string) => void;
        };
      }
    ).AndroidBridge;
  }, []);

  const releaseWebcamStream = useCallback(
    (invalidatePending: boolean, nextStatus?: 'idle' | 'photo' | 'denied' | 'unavailable' | 'error' | 'starting') => {
      if (invalidatePending) {
        camStartSeqRef.current += 1;
      }
      if (engineRef.current.computational.leActive) {
        engineRef.current.computational.leActive = false;
        leAccumulatorRef.current.reset();
        setLeActive(false);
      }
      if (webcamStreamRef.current) {
        void setTrackTorch(false);
        webcamStreamRef.current.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
        webcamStreamRef.current = null;
      }
      if (webcamVideoRef.current) {
        webcamVideoRef.current.srcObject = null;
      }
      engineRef.current.hardwareZoom = { supported: false, min: 1, max: 1, step: 0.1 };
      engineRef.current.hardwareTorch = { supported: false };
      hwExposureAppliedUsRef.current = null;
      exposureQueueRef.current.pending = null;
      aeLockedRef.current = false;
      engineRef.current.aeLocked = false;
      setAeLocked(false);
      setExposureStatus({ error: null, hardwareAppliedEv: null, hardwareMode: null });
      setHwZoomSupported(false);
      setHwZoomBounds({ supported: false, min: 1, max: 1 });
      zoomQueueRef.current.pending = null;
      zoomQueueRef.current.lastApplied = null;
      if (zoomQueueRef.current.trailingTimer) {
        clearTimeout(zoomQueueRef.current.trailingTimer);
        zoomQueueRef.current.trailingTimer = null;
      }
      lastAppliedCinemaFpsRef.current = null;
      if (cinemaApplyTimerRef.current) {
        clearTimeout(cinemaApplyTimerRef.current);
        cinemaApplyTimerRef.current = null;
      }
      resetTrackingPipeline();
      if (engineRef.current.inputType === 'webcam' || nextStatus === 'photo') {
        engineRef.current.inputType = nextStatus === 'photo' ? 'image' : 'idle';
        const fallbackCaps = createDefaultCameraExposureCapabilities('image');
        engineRef.current.exposureCaps = fallbackCaps;
        setExposureCaps(fallbackCaps);
      }
      if (nextStatus && nextStatus !== 'idle') {
        setCameraStatus(nextStatus);
        syncCanvasDimensions();
      }
    },
    [resetTrackingPipeline, setTrackTorch, syncCanvasDimensions]
  );

  const stopLiveWebcam = useCallback(
    (nextStatus: 'photo' | 'error' | 'denied' | 'unavailable' = 'photo') => {
      releaseWebcamStream(true, nextStatus);
    },
    [releaseWebcamStream]
  );

  const startLiveWebcam = useCallback(
    async (overrideFacing?: 'user' | 'environment') => {
      const reqSeq = ++camStartSeqRef.current;
      const androidBridge = getAndroidBridge();
      const isNativeAndroid = Boolean(androidBridge?.isNativeAndroid?.());

      try {
        setCamErrorMsg(null);
        setCameraStatus('starting');

        if (isNativeAndroid && androidBridge?.hasCameraHardware && !androidBridge.hasCameraHardware()) {
          releaseWebcamStream(false, 'unavailable');
          setCamErrorMsg('No camera was detected on this Android device. You can still import a photo.');
          return;
        }

        if (!navigator.mediaDevices?.getUserMedia) {
          releaseWebcamStream(false, 'unavailable');
          setCamErrorMsg(
            isNativeAndroid
              ? 'Camera access is unavailable on this device. You can still import a photo.'
              : 'Camera access requires a secure browser context (HTTPS or localhost) with WebRTC support.'
          );
          return;
        }

        // Cleanly release any previous active stream before opening the single new stream
        releaseWebcamStream(false);

        const targetFacing = overrideFacing || engineRef.current.facingMode;
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: targetFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });

        // Abort if superseded by another camera request, unmount, or photo import
        if (reqSeq !== camStartSeqRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        webcamStreamRef.current = stream;
        const vid = webcamVideoRef.current;
        if (vid) {
          vid.srcObject = stream;
          await vid.play();
          if (reqSeq !== camStartSeqRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            if (webcamStreamRef.current === stream) webcamStreamRef.current = null;
            return;
          }
          if (vid.videoWidth > 0 && vid.videoHeight > 0) {
            faceTrackRef.current.vcam.setFrameSize(vid.videoWidth, vid.videoHeight);
          }
        }

        const track = stream.getVideoTracks()[0];
        if (track) {
          track.onended = () => {
            if (webcamStreamRef.current !== stream) return;
            setExposureStatus({
              error: 'Camera session interrupted — exposure control unavailable.',
              hardwareAppliedEv: null,
              hardwareMode: null,
            });
            setCamErrorMsg('Camera session ended unexpectedly. Tap Retry Camera to reconnect.');
            setCameraStatus('error');
          };
        }
        if (track?.getCapabilities) {
          const caps = track.getCapabilities() as MediaTrackCapabilities & {
            zoom?: { min: number; max: number; step: number };
            torch?: boolean;
          };
          if (caps.zoom && caps.zoom.max > caps.zoom.min) {
            const zMin = caps.zoom.min || 1;
            const zMax = caps.zoom.max || 1;
            const curSettings = track.getSettings?.() as (MediaTrackSettings & { zoom?: number }) | undefined;
            const initHwZoom =
              typeof curSettings?.zoom === 'number' && Number.isFinite(curSettings.zoom)
                ? curSettings.zoom
                : zMin;
            zoomQueueRef.current.lastApplied = initHwZoom;
            engineRef.current.hardwareZoom = {
              supported: true,
              min: zMin,
              max: zMax,
              step: caps.zoom.step || 0.1,
            };
            setHwZoomSupported(true);
            setHwZoomBounds({ supported: true, min: zMin, max: zMax });
          }
          if (caps.torch) {
            engineRef.current.hardwareTorch = { supported: true };
          }
        }
        engineRef.current.inputType = 'webcam';
        engineRef.current.motionRing = [];
        setCameraStatus('active');
        syncCanvasDimensions();
        void ensureModelsLoaded();

        const probedCaps = await probeCameraExposureCapabilities(track, 'webcam');
        if (reqSeq !== camStartSeqRef.current) return;
        engineRef.current.exposureCaps = probedCaps;
        setExposureCaps(probedCaps);

        const curShutterOpt = findShutterOption(engineRef.current.pro.longExposure.duration);
        if (curShutterOpt.id !== 'auto') {
          const hwRes = await applyHardwareShutterConstraint(track, curShutterOpt, probedCaps);
          hwExposureAppliedUsRef.current = hwRes.actualUs;
        } else {
          hwExposureAppliedUsRef.current = null;
        }

        // Preserve existing user EV/AE-L if active; otherwise leave native hardware Auto Exposure untouched on startup
        const evRange = getEffectiveEvRange(probedCaps);
        const userChangedExposure =
          Math.abs(cameraEvRef.current) >= 0.05 || aeLockedRef.current || curShutterOpt.id !== 'auto';

        if (userChangedExposure && evRange.supported && curShutterOpt.id === 'auto') {
          const preservedEv = quantizeEvForHardware(cameraEvRef.current, probedCaps);
          cameraEvRef.current = preservedEv;
          engineRef.current.cameraEv = preservedEv;
          setCameraEv(preservedEv);
          const evRes = await applyHardwareExposureCompensation(
            track,
            preservedEv,
            aeLockedRef.current,
            probedCaps,
            false
          );
          setExposureStatus({
            error: evRes.error,
            hardwareAppliedEv: evRes.appliedEv,
            hardwareMode: evRes.appliedMode,
          });
        } else if (
          curShutterOpt.id === 'auto' &&
          !aeLockedRef.current &&
          probedCaps.currentExposureMode === 'manual' &&
          probedCaps.exposureModeSupported &&
          probedCaps.supportedExposureModes.includes('continuous') &&
          track.applyConstraints
        ) {
          // Recover normal Auto Exposure if camera driver opened in leftover manual mode
          try {
            await track.applyConstraints({
              advanced: [{ exposureMode: 'continuous' } as MediaTrackConstraintSet],
            });
          } catch {
            // ignore if driver rejects mode switch
          }
          cameraEvRef.current = 0;
          engineRef.current.cameraEv = 0;
          setCameraEv(0);
          setExposureStatus({
            error: null,
            hardwareAppliedEv: probedCaps.currentHardwareEv,
            hardwareMode: 'continuous',
          });
        } else {
          if (!evRange.supported) {
            cameraEvRef.current = 0;
            engineRef.current.cameraEv = 0;
            setCameraEv(0);
          }
          setExposureStatus({
            error: null,
            hardwareAppliedEv: probedCaps.currentHardwareEv,
            hardwareMode:
              probedCaps.currentExposureMode ?? (probedCaps.exposureModeSupported ? 'continuous' : null),
          });
        }

        if (overrideFacing && hasRequestedInitialCamRef.current) {
          showToast(`${targetFacing === 'user' ? 'Front' : 'Rear'} camera`);
        }
      } catch (err) {
        if (reqSeq !== camStartSeqRef.current) return;
        const errName = err instanceof DOMException ? err.name : '';
        const isDenied = errName === 'NotAllowedError' || errName === 'PermissionDeniedError';
        const isMissing = errName === 'NotFoundError' || errName === 'DevicesNotFoundError' || errName === 'OverconstrainedError';

        let detail = 'Camera unavailable. Tap Retry Camera or import a photo.';
        if (isDenied) {
          detail = isNativeAndroid
            ? 'Camera permission is required. Enable Camera access in Android System Settings.'
            : 'Camera permission was denied. Allow camera access in your browser settings and tap Retry Camera.';
        } else if (isMissing) {
          detail = 'No usable camera was found on this device. You can still import a photo to apply filters.';
        } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
          detail = 'Camera is currently in use by another app or unavailable. Close other camera apps and retry.';
        } else if (err instanceof Error && err.message) {
          detail = `Could not start camera: ${err.message}`;
        }

        releaseWebcamStream(false, isDenied ? 'denied' : isMissing ? 'unavailable' : 'error');
        setCamErrorMsg(detail);
      }
    },
    [ensureModelsLoaded, getAndroidBridge, releaseWebcamStream, showToast, syncCanvasDimensions]
  );

  const retryLiveCamera = useCallback(() => {
    const androidBridge = getAndroidBridge();
    androidBridge?.prepareCameraRetry?.();
    void startLiveWebcam();
  }, [getAndroidBridge, startLiveWebcam]);

  const flipCameraLens = useCallback(async () => {
    triggerHaptic('tap');
    const next: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(next);
    engineRef.current.facingMode = next;
    engineRef.current.focusCrop.sourceX = 0.5;
    engineRef.current.focusCrop.sourceY = 0.44;
    engineRef.current.focusCrop.anchorX = 0.5;
    engineRef.current.focusCrop.anchorY = 0.44;
    engineRef.current.focusCrop.effectiveFocus = { x: 0.5, y: 0.44 };
    setPro((p) => ({ ...p, focusPoint: { x: 0.5, y: 0.44 } }));
    resetTrackingPipeline();
    await startLiveWebcam(next);
  }, [facingMode, resetTrackingPipeline, startLiveWebcam]);

  const subscribeLiveZoom = useCallback(
    (listener: (nextZoom: number, continuous: boolean) => void) => {
      zoomListenersRef.current.add(listener);
      return () => {
        zoomListenersRef.current.delete(listener);
      };
    },
    []
  );

  const notifyZoomListeners = useCallback((nextZoom: number, continuous: boolean) => {
    for (const fn of zoomListenersRef.current) {
      fn(nextZoom, continuous);
    }
  }, []);

  const scheduleHardwareZoomApply = useCallback((targetZoom: number, immediate = false) => {
    if (
      engineRef.current.inputType !== 'webcam' ||
      !webcamStreamRef.current ||
      !engineRef.current.hardwareZoom.supported
    ) {
      return;
    }
    const fc = engineRef.current.focusCrop;
    const isCenteredAnchor = Math.hypot(fc.anchorX - 0.5, fc.anchorY - 0.5) <= 0.08;
    const hw = engineRef.current.hardwareZoom;
    const hwTarget = isCenteredAnchor ? clamp(targetZoom, hw.min, hw.max) : hw.min;

    const q = zoomQueueRef.current;
    if (q.lastApplied !== null && Math.abs(hwTarget - q.lastApplied) < 0.015) {
      return;
    }
    q.pending = hwTarget;

    const flush = async () => {
      if (q.inFlight) return;
      q.inFlight = true;
      try {
        while (q.pending !== null) {
          const nextVal = q.pending;
          q.pending = null;
          const track = webcamStreamRef.current?.getVideoTracks()[0];
          if (!track?.applyConstraints) break;
          try {
            await track.applyConstraints({
              advanced: [{ zoom: nextVal } as MediaTrackConstraintSet],
            });
            q.lastApplied = nextVal;
          } catch {
            break;
          }
        }
      } finally {
        q.inFlight = false;
      }
    };

    const now = performance.now();
    if (immediate) {
      if (q.trailingTimer) {
        clearTimeout(q.trailingTimer);
        q.trailingTimer = null;
      }
      q.nextAllowedAt = now + 135;
      void flush();
      return;
    }

    if (now >= q.nextAllowedAt && !q.inFlight) {
      q.nextAllowedAt = now + 135;
      void flush();
    } else if (!q.trailingTimer) {
      const delay = Math.max(24, q.nextAllowedAt - now);
      q.trailingTimer = setTimeout(() => {
        q.trailingTimer = null;
        q.nextAllowedAt = performance.now() + 135;
        if (q.pending !== null) void flush();
      }, delay);
    }
  }, []);

  const handleContinuousZoom = useCallback(
    (newZoom: number, isContinuous = false) => {
      const ft = faceTrackRef.current;
      if (ft.lock.active) {
        const zMin = 1.0;
        const zMax = Math.max(1.0, ft.vcam.zoomMax);
        const clamped = clamp(Number(newZoom) || 1.0, zMin, zMax);
        const base = Math.max(1.0, ft.vcam.base);
        ft.vcam.user = clamp(clamped / base, zMin / base, zMax / base);
        liveZoomActiveRef.current = isContinuous;
        liveZoomRef.current = clamped;
        notifyZoomListeners(clamped, isContinuous);
        if (!isContinuous) {
          setLiveZoom(clamped);
          syncTrackingHudNow();
        }
        return;
      }

      const hw = engineRef.current.hardwareZoom;
      const minZ = hw.supported ? Math.min(1.0, Math.max(0.5, hw.min)) : 1.0;
      const maxZ = hw.supported ? Math.max(8.0, hw.max) : 8.0;
      const z = clamp(Number(newZoom) || 1.0, minZ, maxZ);

      const fc = engineRef.current.focusCrop;
      if (!isContinuous) {
        fc.anchorX = fc.sourceX;
        fc.anchorY = fc.sourceY;
      }

      liveZoomActiveRef.current = isContinuous;
      liveZoomRef.current = z;
      engineRef.current.pro.zoom = z;
      notifyZoomListeners(z, isContinuous);
      scheduleHardwareZoomApply(z, !isContinuous);

      if (!isContinuous) {
        setLiveZoom(z);
        setPro((p) => (Math.abs(p.zoom - z) < 0.005 ? p : { ...p, zoom: z }));
      }
    },
    [notifyZoomListeners, scheduleHardwareZoomApply, syncTrackingHudNow]
  );

  const setZoomLevel = useCallback(
    async (newZoom: number) => {
      handleContinuousZoom(newZoom, false);
    },
    [handleContinuousZoom]
  );

  const unlockTrackedSubject = useCallback(() => {
    const ft = faceTrackRef.current;
    if (!ft.lock.active) return;
    ft.lock.clear();
    ft.lockEpoch += 1;
    ft.lastLockMissed = false;
    ft.pinch.reset();
    ft.hand = null;
    ft.vcam.user = 1.0;
    syncTrackingHudNow();
    showToast('Subject unlocked — easing to full view');
  }, [showToast, syncTrackingHudNow]);

  const lockLargestSubject = useCallback(() => {
    const ft = faceTrackRef.current;
    if (ft.lock.lockLargest(ft.tracks)) {
      ft.lockEpoch += 1;
      ft.lastLockMissed = false;
      ft.pinch.reset();
      ft.hand = null;
      syncTrackingHudNow();
      showToast(`Locked on #${ft.lock.id}`);
    } else {
      showToast('No face detected to lock');
    }
  }, [showToast, syncTrackingHudNow]);

  const adjustVirtualZoomStep = useCallback(
    (factor: number) => {
      const ft = faceTrackRef.current;
      if (ft.lock.active) {
        ft.vcam.adjust(factor);
        syncTrackingHudNow();
      } else {
        void setZoomLevel(engineRef.current.pro.zoom * factor);
      }
    },
    [setZoomLevel, syncTrackingHudNow]
  );

  const resetVirtualZoom = useCallback(() => {
    const ft = faceTrackRef.current;
    ft.vcam.user = 1.0;
    ft.pinch.reset();
    if (!ft.lock.active) {
      void setZoomLevel(1.0);
    }
    syncTrackingHudNow();
    showToast('Zoom reset');
  }, [setZoomLevel, showToast, syncTrackingHudNow]);

  const toggleAutoFrameMode = useCallback(() => {
    setAutoFrameEnabled((prev) => {
      const next = !prev;
      faceTrackRef.current.autoFrame = next;
      showToast(`Auto-Frame ${next ? 'ON' : 'OFF'}`);
      return next;
    });
  }, [showToast]);

  const toggleDebugOverlayMode = useCallback(() => {
    setDebugOverlay((prev) => {
      const next = !prev;
      faceTrackRef.current.debugOverlay = next;
      showToast(`Tracking Debug ${next ? 'ON' : 'OFF'}`);
      return next;
    });
  }, [showToast]);

  const renderCleanExportFrame = useCallback(
    (
      targetCanvas: HTMLCanvasElement,
      flashFill = false,
      warmToneFlash = false,
      sourceOverrideCanvas?: HTMLCanvasElement
    ) => {
      const out = outCanvasRef.current;
      const work = sourceOverrideCanvas || workCanvasRef.current;
      let fxC = fxCanvasRef.current;
      let effC = effCanvasRef.current;
      if (!out || !work || !fxC || !effC) return;

      if (sourceOverrideCanvas) {
        const expFx = document.createElement('canvas');
        expFx.width = work.width;
        expFx.height = work.height;
        const expEff = document.createElement('canvas');
        expEff.width = work.width;
        expEff.height = work.height;
        fxC = expFx;
        effC = expEff;
      }

      const w = out.width;
      const h = out.height;
      targetCanvas.width = w;
      targetCanvas.height = h;
      const ctx = targetCanvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      const eng = engineRef.current;
      const now = performance.now();
      const effFocus = eng.focusCrop.effectiveFocus;
      if (['mono', 'phosphor', 'amber', 'invert', 'braille'].includes(eng.mode)) {
        renderAsciiAndBrailleModes(ctx, work, w, h, eng.mode, eng.studio.density, eng.studio.contrast, eng.studio.noiseGate);
      } else {
        renderVisualModes(ctx, work, fxC, effC, w, h, eng.mode, now, effFocus);
      }
      if (flashFill) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const grad = ctx.createRadialGradient(
          w * 0.5,
          h * 0.45,
          w * 0.04,
          w * 0.5,
          h * 0.45,
          Math.max(w, h) * 0.72
        );
        if (warmToneFlash) {
          const strength = Math.max(0.1, Math.min(1, eng.pro.retinaFlashIntensity / 100));
          const centerAlpha = (0.08 + strength * 0.34).toFixed(3);
          const edgeAlpha = (0.015 + strength * 0.075).toFixed(3);
          grad.addColorStop(0, `rgba(255, 240, 210, ${centerAlpha})`);
          grad.addColorStop(1, `rgba(255, 224, 178, ${edgeAlpha})`);
        } else {
          grad.addColorStop(0, 'rgba(255, 250, 240, 0.24)');
          grad.addColorStop(1, 'rgba(255, 250, 240, 0.04)');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      applyPostOverlaysAndCinemaFx(ctx, targetCanvas, w, h, now, eng.fx, eng.pro);
      const activeCamEv =
        eng.inputType === 'webcam' && eng.exposureCaps.exposureCompensationSupported ? eng.cameraEv : 0;
      renderAnalogViewfinderAndGuides(
        ctx,
        w,
        h,
        now,
        eng.pro,
        activeCamEv + eng.light.exposure,
        eng.avgSceneLum,
        false,
        true
      );
    },
    []
  );

  const downloadAsset = useCallback(
    async (
      canvasOrUrl: HTMLCanvasElement | string,
      filename: string,
      exposureMeta?: CaptureExposureMeta
    ) => {
      try {
        let blob: Blob | null = null;
        if (typeof canvasOrUrl === 'string') {
          const res = await fetch(canvasOrUrl);
          blob = await res.blob();
        } else {
          blob = await new Promise<Blob | null>((resolve) => canvasOrUrl.toBlob(resolve, 'image/png'));
        }
        if (!blob) return;
        if (exposureMeta && filename.toLowerCase().endsWith('.png')) {
          blob = await injectPngExposureMetadata(blob, exposureMeta);
        }

        const androidBridge = (
          window as unknown as {
            AndroidBridge?: { saveMedia?: (base64: string, name: string, mime: string) => void };
          }
        ).AndroidBridge;

        if (androidBridge?.saveMedia) {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          });
          androidBridge.saveMedia(dataUrl, filename, blob.type || 'image/png');
          showToast(`Saved ${filename}`);
          return;
        }

        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        showToast(`Saved ${filename}`);
      } catch {
        showToast('Unable to export file');
      }
    },
    [showToast]
  );

  const buildCurrentExposureMeta = useCallback(
    (override?: Partial<CaptureExposureMeta>): CaptureExposureMeta => {
      const eng = engineRef.current;
      const opt = findShutterOption(eng.pro.longExposure.duration);
      const plan = resolveExposurePlan(opt, eng.exposureCaps);
      const hwSec =
        hwExposureAppliedUsRef.current != null
          ? hwExposureAppliedUsRef.current / 1e6
          : eng.exposureCaps.currentExposureUs != null
          ? eng.exposureCaps.currentExposureUs / 1e6
          : null;
      const hwEvActive =
        eng.inputType === 'webcam' && eng.exposureCaps.exposureCompensationSupported;
      const totalEv = (hwEvActive ? eng.cameraEv : 0) + eng.light.exposure;
      return {
        shutterLabel: opt.label,
        shutterSec: opt.seconds ?? hwSec,
        method: plan.method,
        methodLabel: plan.detailLabel,
        iso: Math.round(eng.pro.isoGrain),
        ev: Number(totalEv.toFixed(2)),
        hardwareExposureAppliedUs: hwExposureAppliedUsRef.current,
        hardwareEvApplied: hwEvActive ? eng.cameraEv : null,
        aeLocked: eng.aeLocked,
        exposureSource: hwEvActive ? 'hardware' : eng.light.exposure !== 0 ? 'darkroom' : 'neutral',
        ...override,
      };
    },
    []
  );

  const saveCapturedCanvas = useCallback(
    (
      capCanvas: HTMLCanvasElement,
      toastText: string,
      exposureMeta?: CaptureExposureMeta,
      forceStill = false
    ) => {
      const eng = engineRef.current;
      const stillDataUrl = capCanvas.toDataURL('image/png');
      // Strictly scope Motion Photo capture to MOTION PHOTO dial mode
      const isMotionCapture = !forceStill && eng.dialMode === 'motion_photo';
      const preFrames = isMotionCapture ? [...eng.motionRing].slice(-10) : [];
      const frames = preFrames.length > 0 ? [...preFrames, stillDataUrl] : [stillDataUrl];
      const filmCode = FILTER_CATALOG.find((f) => f.id === eng.mode)?.code || eng.mode.toUpperCase();
      const captureId = Date.now();
      const finalMeta = exposureMeta || buildCurrentExposureMeta();

      const item: CaptureItem = {
        id: captureId,
        timestamp: new Date().toLocaleTimeString(),
        kind: 'photo',
        primaryUrl: stillDataUrl,
        frames,
        isMotion: isMotionCapture || frames.length > 1,
        filmCode,
        exposureMeta: finalMeta,
      };
      addCapture(item);

      if (isMotionCapture) {
        eng.postBurst = { captureId, remaining: 6, lastTick: performance.now() };
      }

      showToast(isMotionCapture && !eng.pro.focusStack ? 'Motion Photo captured' : toastText);
    },
    [addCapture, buildCurrentExposureMeta, showToast]
  );

  const gradeSensorCanvas = useCallback((sensorCanvas: HTMLCanvasElement): HTMLCanvasElement => {
    const eng = engineRef.current;
    const w = sensorCanvas.width;
    const h = sensorCanvas.height;
    const sCtx = sensorCanvas.getContext('2d', { willReadFrequently: true });
    if (!sCtx) return sensorCanvas;
    const img = sCtx.getImageData(0, 0, w, h);
    const data = img.data;
    const now = performance.now();
    const total = w * h;

    if (eng.style !== 'standard' && eng.mode !== 'original') {
      applyPhotographicStyleInPlace(data, eng.style);
    }

    const effLight = eng.hdrEnabled
      ? {
          ...eng.light,
          shadows: Math.min(100, eng.light.shadows + 32),
          highlights: Math.max(-100, eng.light.highlights - 24),
        }
      : eng.light;
    const effDetail = eng.hdrEnabled
      ? {
          ...eng.detail,
          clarity: Math.min(100, eng.detail.clarity + 16),
        }
      : eng.detail;
    const effFocus = eng.focusCrop.effectiveFocus;
    const effPro =
      effFocus.x === eng.pro.focusPoint.x && effFocus.y === eng.pro.focusPoint.y
        ? eng.pro
        : { ...eng.pro, focusPoint: effFocus };

    applyStudioGradingAndDetail(data, w, h, now, {
      light: effLight,
      color: eng.color,
      detail: effDetail,
      fx: eng.fx,
      wbKelvin: eng.studio.wbKelvin,
      wbTint: eng.studio.wbTint,
      focusPoint: effFocus,
      focusMode: eng.pro.focusMode,
    });

    if (eng.mode !== 'original') {
      applyRetroShiftPixelPass(data, w, h, now, eng.pro.retroShift, eng.pro.retroShiftIntensity);
    }

    applyCinemaProPreEffects(data, w, h, now, effPro, eng.computational);
    sCtx.putImageData(img, 0, 0);
    return sensorCanvas;
  }, []);

  const captureSnapshotNow = useCallback(
    (
      flashFill: boolean,
      warmToneFlash: boolean,
      toastText: string,
      exposureMetaOverride?: CaptureExposureMeta,
      forceStill = false
    ) => {
      const capCanvas = captureCanvasRef.current;
      const srcCanvas = srcCanvasRef.current;
      const workCanvas = workCanvasRef.current;
      if (!capCanvas || !srcCanvas || !workCanvas) return;

      const eng = engineRef.current;
      playBeep(1120, 0.06, 0.07);

      if (eng.pro.focusStack) {
        const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
        if (!wCtx) return;
        const ww = workCanvas.width;
        const wh = workCanvas.height;
        const planes: Uint8ClampedArray[] = [new Uint8ClampedArray(wCtx.getImageData(0, 0, ww, wh).data)];
        showToast('Focus Stacking 3 planes...');

        const grabNextPlane = () => {
          const curW = workCanvas.width;
          const curH = workCanvas.height;
          if (curW === ww && curH === wh) {
            planes.push(new Uint8ClampedArray(wCtx.getImageData(0, 0, ww, wh).data));
          } else {
            planes.push(planes[0]);
          }
          if (planes.length < 3) {
            setTimeout(grabNextPlane, 55);
            return;
          }
          const stackCanvas = document.createElement('canvas');
          stackCanvas.width = ww;
          stackCanvas.height = wh;
          const sCtx = stackCanvas.getContext('2d', { willReadFrequently: true });
          if (sCtx) {
            const fusedImg = sCtx.createImageData(ww, wh);
            fuseFocusStackImageData(planes, ww, wh, fusedImg.data);
            sCtx.putImageData(fusedImg, 0, 0);
            renderCleanExportFrame(capCanvas, flashFill, warmToneFlash, stackCanvas);
          } else {
            renderCleanExportFrame(capCanvas, flashFill, warmToneFlash);
          }
          saveCapturedCanvas(capCanvas, 'Focus Stacked (3 planes) captured', exposureMetaOverride, true);
        };

        setTimeout(grabNextPlane, 55);
        return;
      }

      renderCleanExportFrame(capCanvas, flashFill, warmToneFlash);
      saveCapturedCanvas(capCanvas, toastText, exposureMetaOverride, forceStill);
    },
    [playBeep, renderCleanExportFrame, saveCapturedCanvas, showToast]
  );

  const executeImmediateShutterCapture = useCallback(
    (exposureMetaOverride?: CaptureExposureMeta, forceStill = false) => {
      const capCanvas = captureCanvasRef.current;
      const srcCanvas = srcCanvasRef.current;
      if (!capCanvas || !srcCanvas) return;
      if (capturingFlashRef.current) return;

      const eng = engineRef.current;
      const useFlash = eng.flashMode === 'on' || (eng.flashMode === 'auto' && eng.avgSceneLum < 92);

      if (!useFlash) {
        triggerHaptic('photo');
        triggerCaptureFlash('photo');
        captureSnapshotNow(
          false,
          false,
          'Photo captured',
          exposureMetaOverride,
          forceStill
        );
        return;
      }

      capturingFlashRef.current = true;
      const isFrontFacing = eng.facingMode === 'user';

      if (isFrontFacing) {
        setRetinaFlashActive(true);
        const preDelayMs = eng.inputType === 'webcam' ? 280 : 120;
        setTimeout(() => {
          triggerHaptic('photo');
          captureSnapshotNow(
            true,
            true,
            'Warm Flash captured',
            exposureMetaOverride,
            forceStill
          );
          setTimeout(() => {
            setRetinaFlashActive(false);
            capturingFlashRef.current = false;
          }, 200);
        }, preDelayMs);
        return;
      }

      void (async () => {
        const torchLit = eng.inputType === 'webcam' ? await setTrackTorch(true) : false;

        const preDelayMs = torchLit ? 260 : 95;
        setTimeout(() => {
          triggerHaptic('photo');
          triggerCaptureFlash(torchLit ? 'burst' : 'photo');
          captureSnapshotNow(
            !torchLit,
            false,
            'Flash frame captured',
            exposureMetaOverride,
            forceStill
          );
          setTimeout(() => {
            if (torchLit) void setTrackTorch(false);
            capturingFlashRef.current = false;
          }, 120);
        }, preDelayMs);
      })();
    },
    [captureSnapshotNow, setTrackTorch, triggerCaptureFlash]
  );

  const applyCinemaTrackConstraints = useCallback(
    async (targetDial: CameraDialMode, fps: number, _shutterAngle: number) => {
      if (engineRef.current.inputType !== 'webcam' || !webcamStreamRef.current) return;
      const track = webcamStreamRef.current.getVideoTracks()[0];
      if (!track?.applyConstraints) return;
      const targetFps = targetDial === 'slomo' ? 60 : targetDial === 'video' ? fps : 30;
      if (lastAppliedCinemaFpsRef.current !== targetFps) {
        lastAppliedCinemaFpsRef.current = targetFps;
        try {
          await track.applyConstraints({ frameRate: { ideal: targetFps } });
        } catch {
          // browser/camera may lock sensor framerate
        }
      }
      // Only re-apply exposure constraints if EV bias, AE Lock, or manual shutter is active
      const caps = engineRef.current.exposureCaps;
      const needsExposureSync =
        aeLockedRef.current ||
        Math.abs(cameraEvRef.current) >= 0.05 ||
        engineRef.current.pro.longExposure.duration !== 'auto';
      if (needsExposureSync && (getEffectiveEvRange(caps).supported || aeLockedRef.current)) {
        scheduleHardwareExposureApply(cameraEvRef.current, aeLockedRef.current);
      }
    },
    [scheduleHardwareExposureApply]
  );

  const stopTimelapseRecording = useCallback(async () => {
    if (timelapseTimerRef.current) {
      clearInterval(timelapseTimerRef.current);
      timelapseTimerRef.current = null;
    }
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    engineRef.current.isRecording = false;
    setIsRecording(false);
    const frames = timelapseFramesRef.current;
    timelapseFramesRef.current = [];
    setTlFramesCount(0);

    if (frames.length === 0) {
      triggerHaptic('tap');
      showToast('Time-Lapse cancelled (0 frames)');
      return;
    }
    triggerHaptic('video-stop');
    triggerCaptureFlash('video-stop');
    if (typeof MediaRecorder === 'undefined') {
      showToast('Video encoder unavailable');
      return;
    }

    showToast(`Stitching ${frames.length} Time-Lapse frames...`);
    const stitchCanvas = document.createElement('canvas');
    stitchCanvas.width = frames[0].width;
    stitchCanvas.height = frames[0].height;
    const sCtx = stitchCanvas.getContext('2d', { alpha: false });
    if (!sCtx) return;

    const stream = stitchCanvas.captureStream(24);
    const mimeOptions = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mimeType = mimeOptions.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const recorder = new MediaRecorder(stream, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: engineRef.current.pro.cinemaVideo.bitrateMbps * 1_000_000,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
      const url = URL.createObjectURL(blob);
      const filmCode = FILTER_CATALOG.find((f) => f.id === engineRef.current.mode)?.code || 'TL';
      const item: CaptureItem = {
        id: Date.now(),
        timestamp: new Date().toLocaleTimeString(),
        kind: 'video',
        primaryUrl: url,
        frames: [],
        isMotion: false,
        filmCode,
        playbackRate: 1,
        videoModeTag: 'TIME-LAPSE',
      };
      addCapture(item);
      showToast(`Time-Lapse (${frames.length}f) saved to Gallery`);
    };

    sCtx.drawImage(frames[0], 0, 0);
    recorder.start(100);
    let idx = 0;
    const playStep = setInterval(() => {
      if (idx >= frames.length) {
        clearInterval(playStep);
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }
      sCtx.drawImage(frames[idx], 0, 0, stitchCanvas.width, stitchCanvas.height);
      idx++;
    }, Math.round(1000 / 24));
  }, [addCapture, showToast, triggerCaptureFlash]);

  const stopVideoRecording = useCallback(() => {
    if (timelapseTimerRef.current) {
      void stopTimelapseRecording();
      return;
    }
    const wasRecording =
      engineRef.current.isRecording ||
      (mediaRecorderRef.current !== null && mediaRecorderRef.current.state !== 'inactive');
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== 'inactive') {
      mr.stop();
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    void setTrackTorch(false);
    setRetinaFlashActive(false);
    engineRef.current.isRecording = false;
    setIsRecording(false);
    if (wasRecording) {
      triggerHaptic('video-stop');
      triggerCaptureFlash('video-stop');
      playBeep(760, 0.055, 0.06);
    }
  }, [playBeep, setTrackTorch, stopTimelapseRecording, triggerCaptureFlash]);

  const startTimelapseRecording = useCallback(() => {
    const out = outCanvasRef.current;
    const recSource = recCanvasRef.current || out;
    if (!out || !recSource) return;
    renderCleanExportFrame(recSource);
    const intervalSec = Math.max(0.5, engineRef.current.pro.cinemaVideo.timelapseIntervalSec || 1);
    const snapFrame = () => {
      const curSrc = recCanvasRef.current || outCanvasRef.current;
      if (!curSrc || curSrc.width <= 0 || curSrc.height <= 0) return;
      const cap = document.createElement('canvas');
      const sc = Math.min(1, 960 / Math.max(curSrc.width, curSrc.height));
      cap.width = Math.max(160, Math.round(curSrc.width * sc));
      cap.height = Math.max(120, Math.round(curSrc.height * sc));
      const cCtx = cap.getContext('2d', { alpha: false });
      if (cCtx) {
        cCtx.drawImage(curSrc, 0, 0, cap.width, cap.height);
        timelapseFramesRef.current.push(cap);
        setTlFramesCount(timelapseFramesRef.current.length);
      }
    };

    engineRef.current.isRecording = true;
    timelapseFramesRef.current = [];
    snapFrame();
    setIsRecording(true);
    setRecordingSeconds(0);
    triggerHaptic('video-start');
    triggerCaptureFlash('video-start');
    playBeep(980, 0.06, 0.07);
    showToast(`Time-Lapse every ${intervalSec}s started`);

    timelapseTimerRef.current = setInterval(() => {
      if (timelapseFramesRef.current.length >= 600) {
        void stopTimelapseRecording();
        return;
      }
      snapFrame();
    }, Math.round(intervalSec * 1000));

    recTimerRef.current = setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
  }, [playBeep, renderCleanExportFrame, showToast, stopTimelapseRecording, triggerCaptureFlash]);

  const startVideoRecording = useCallback(async () => {
    if (engineRef.current.dialMode === 'timelapse') {
      startTimelapseRecording();
      return;
    }
    const out = outCanvasRef.current;
    const recSource = recCanvasRef.current || out;
    if (!out || !recSource || typeof MediaRecorder === 'undefined') {
      triggerHaptic('error');
      showToast('Video recording unsupported in this browser');
      return;
    }
    try {
      const eng = engineRef.current;
      const isSlomo = eng.dialMode === 'slomo';
      const targetFps = isSlomo ? 60 : Math.max(24, eng.pro.cinemaVideo.fps);
      renderCleanExportFrame(recSource);
      eng.isRecording = true;
      const canvasStream = recSource.captureStream(targetFps);
      const combinedStream = new MediaStream(canvasStream.getVideoTracks());

      if (!isSlomo && eng.pro.cinemaVideo.recordAudio && navigator.mediaDevices?.getUserMedia) {
        try {
          const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          micStreamRef.current = micStream;
          micStream.getAudioTracks().forEach((track) => combinedStream.addTrack(track));
        } catch {
          showToast('Mic unavailable — recording video only');
        }
      }

      const mimeOptions = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      const mimeType = mimeOptions.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = new MediaRecorder(combinedStream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: eng.pro.cinemaVideo.bitrateMbps * 1_000_000,
      });
      recordedChunksRef.current = [];
      const capturedSlomoSpeed = eng.pro.cinemaVideo.slomoSpeed;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: mimeType || 'video/webm' });
        const url = URL.createObjectURL(blob);
        const filmCode = FILTER_CATALOG.find((f) => f.id === engineRef.current.mode)?.code || 'REEL';
        const item: CaptureItem = {
          id: Date.now(),
          timestamp: new Date().toLocaleTimeString(),
          kind: 'video',
          primaryUrl: url,
          frames: [],
          isMotion: false,
          filmCode,
          playbackRate: isSlomo ? capturedSlomoSpeed : 1,
          videoModeTag: isSlomo ? 'SLO-MO' : 'VIDEO',
        };
        addCapture(item);
        showToast(isSlomo ? `Slo-Mo (${capturedSlomoSpeed}×) saved to Gallery` : 'Pro Video saved to Gallery');
      };
      recorder.start(200);
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      setRecordingSeconds(0);
      if (eng.flashMode === 'on' && eng.inputType === 'webcam' && eng.facingMode === 'environment') {
        void setTrackTorch(true);
      }
      recTimerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
      triggerHaptic('video-start');
      triggerCaptureFlash('video-start');
      playBeep(980, 0.06, 0.07);
      showToast(
        isSlomo
          ? `Recording Slo-Mo (${targetFps}fps → ${capturedSlomoSpeed}×)`
          : `Recording ${targetFps}fps · ${eng.pro.cinemaVideo.shutterAngle}°`
      );
    } catch {
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }
      engineRef.current.isRecording = false;
      triggerHaptic('error');
      showToast('Could not start video recording');
    }
  }, [
    addCapture,
    playBeep,
    renderCleanExportFrame,
    setTrackTorch,
    showToast,
    startTimelapseRecording,
    triggerCaptureFlash,
  ]);

  const updatePanoPreviewUi = useCallback((pct: number) => {
    const stitcher = panoStitcherRef.current;
    setPanoStatus({ slices: stitcher.slices, pct });
    const prevCanvas = panoPreviewCanvasRef.current;
    const pData = stitcher.getPreviewCanvas();
    if (prevCanvas && pData) {
      const ctx = prevCanvas.getContext('2d', { alpha: false });
      if (ctx) {
        ctx.fillStyle = '#0b0b0c';
        ctx.fillRect(0, 0, prevCanvas.width, prevCanvas.height);
        const drawW = Math.min(prevCanvas.width, Math.round((pData.width / stitcher.maxW) * prevCanvas.width));
        ctx.drawImage(pData.canvas, 0, 0, pData.width, pData.height, 0, 0, Math.max(8, drawW), prevCanvas.height);
      }
    }
  }, []);

  const cancelPanorama = useCallback(() => {
    if (!panoStitcherRef.current.active) return;
    panoStitcherRef.current.reset();
    setPanoActive(false);
    setPanoStatus({ slices: 0, pct: 0 });
    showToast('Panorama cancelled');
  }, [showToast]);

  const finishPanorama = useCallback(() => {
    const stitcher = panoStitcherRef.current;
    if (!stitcher.active) return;
    const panoCanvas = stitcher.exportCroppedCanvas();
    const totalSlices = stitcher.slices;
    stitcher.reset();
    setPanoActive(false);
    setPanoStatus({ slices: 0, pct: 0 });
    if (!panoCanvas) {
      showToast('Panorama capture empty');
      return;
    }
    triggerHaptic('photo');
    triggerCaptureFlash('photo');
    playBeep(1120, 0.06, 0.07);
    const meta = buildCurrentExposureMeta();
    const url = panoCanvas.toDataURL('image/png');
    const filmCode = FILTER_CATALOG.find((f) => f.id === engineRef.current.mode)?.code || 'PANO';
    const item: CaptureItem = {
      id: Date.now(),
      timestamp: new Date().toLocaleTimeString(),
      kind: 'photo',
      primaryUrl: url,
      frames: [url],
      isMotion: false,
      isPano: true,
      filmCode,
      exposureMeta: meta,
    };
    addCapture(item);
    showToast(`Panorama stitched (${totalSlices} slices)`);
  }, [addCapture, buildCurrentExposureMeta, playBeep, showToast, triggerCaptureFlash]);

  useEffect(() => {
    panoFinishRef.current = finishPanorama;
  }, [finishPanorama]);

  const startPanorama = useCallback(() => {
    const out = outCanvasRef.current;
    if (!out) return;
    const sliceW = Math.max(240, Math.min(520, out.width));
    const sliceH = Math.max(200, Math.round((sliceW * out.height) / Math.max(1, out.width)));
    const stitcher = panoStitcherRef.current;
    stitcher.start(sliceW, sliceH);
    const first = stitcher.processFrame(out, true);
    panoLastFeedRef.current = performance.now();
    setPanoActive(true);
    updatePanoPreviewUi(first.progressPct);
    triggerHaptic('video-start');
    triggerCaptureFlash('burst');
    playBeep(860, 0.05, 0.06);
    showToast('Pan slowly right — tap Shutter when done');
  }, [playBeep, showToast, triggerCaptureFlash, updatePanoPreviewUi]);

  const capturePanoManualSlice = useCallback(() => {
    const out = outCanvasRef.current;
    const stitcher = panoStitcherRef.current;
    if (!out || !stitcher.active) return;
    const res = stitcher.processFrame(out, true);
    panoLastFeedRef.current = performance.now();
    updatePanoPreviewUi(res.progressPct);
    triggerHaptic('burst');
    triggerCaptureFlash('burst');
    if (stitcher.stitchedW >= stitcher.maxW - 12) {
      finishPanorama();
    }
  }, [finishPanorama, triggerCaptureFlash, updatePanoPreviewUi]);

  const cancelLongExposure = useCallback(() => {
    const eng = engineRef.current;
    if (!eng.computational.leActive) return;
    eng.computational.leActive = false;
    eng.leHardwareWaitOnly = false;
    eng.leIsBulb = false;
    leFinalizingRef.current = false;
    lePlanRef.current = null;
    leAccumulatorRef.current.reset();
    setLeActive(false);
    showToast('Exposure cancelled');
  }, [showToast]);

  const finalizeLongExposure = useCallback(() => {
    const eng = engineRef.current;
    if (!eng.computational.leActive || leFinalizingRef.current) return;
    leFinalizingRef.current = true;

    const plan = lePlanRef.current;
    const elapsedMs = Math.max(60, performance.now() - eng.computational.leStart);
    const compMode = !eng.leHardwareWaitOnly;
    const frameCount = leAccumulatorRef.current.frameCount;
    const alignedCount = leAccumulatorRef.current.alignedCount;

    eng.computational.leActive = false;
    eng.leHardwareWaitOnly = false;
    eng.leIsBulb = false;
    setLeActive(false);

    const capCanvas = captureCanvasRef.current;
    if (!capCanvas || !plan) {
      leAccumulatorRef.current.reset();
      leFinalizingRef.current = false;
      return;
    }

    const shutterDisplay = plan.isBulb
      ? `BULB ${(elapsedMs / 1000).toFixed(1)}s`
      : plan.option.label;

    const meta = buildCurrentExposureMeta({
      shutterLabel: shutterDisplay,
      shutterSec: Number((elapsedMs / 1000).toFixed(2)),
      method: plan.method,
      methodLabel: plan.detailLabel,
      framesAccumulated: compMode ? frameCount : 1,
      alignedFrames: compMode ? alignedCount : 0,
    });

    if (compMode && frameCount > 0) {
      const finishedRaw = leAccumulatorRef.current.finishToCanvas(elapsedMs);
      if (finishedRaw) {
        const exportWork = document.createElement('canvas');
        exportWork.width = finishedRaw.width;
        exportWork.height = finishedRaw.height;
        exportWork.getContext('2d')?.drawImage(finishedRaw, 0, 0);
        gradeSensorCanvas(exportWork);

        triggerHaptic('photo');
        triggerCaptureFlash('photo');
        playBeep(1120, 0.06, 0.07);
        renderCleanExportFrame(capCanvas, false, false, exportWork);
        saveCapturedCanvas(
          capCanvas,
          `${shutterDisplay} (${plan.badge} · ${frameCount}f) captured`,
          meta,
          true
        );
        leAccumulatorRef.current.reset();
        lePlanRef.current = null;
        leFinalizingRef.current = false;
        return;
      }
    }

    // Hardware sensor long exposure (single exposed frame after shutter duration)
    leAccumulatorRef.current.reset();
    lePlanRef.current = null;
    leFinalizingRef.current = false;
    executeImmediateShutterCapture(meta, true);
  }, [
    buildCurrentExposureMeta,
    executeImmediateShutterCapture,
    gradeSensorCanvas,
    playBeep,
    renderCleanExportFrame,
    saveCapturedCanvas,
    triggerCaptureFlash,
  ]);

  useEffect(() => {
    leFinalizeRef.current = finalizeLongExposure;
  }, [finalizeLongExposure]);

  const startLongExposure = useCallback(
    (overridePlan?: ExposurePlan) => {
      const eng = engineRef.current;
      const comp = eng.computational;
      if (comp.leActive) {
        if (eng.leIsBulb) {
          finalizeLongExposure();
        } else {
          cancelLongExposure();
        }
        return;
      }

      const rawOpt = findShutterOption(eng.pro.longExposure.duration);
      const effectiveOpt =
        rawOpt.id === 'auto' ? findShutterOption('2') : rawOpt;
      const plan = overridePlan || resolveExposurePlan(effectiveOpt, eng.exposureCaps);

      if (rawOpt.id === 'auto') {
        setPro((p) => ({ ...p, longExposure: { ...p.longExposure, duration: effectiveOpt.id } }));
      }

      const out = outCanvasRef.current;
      const { sw, sh } = getSourceDims();
      const targetAspect = getTargetAspect(sw, sh, eng.pro.aspectRatio, eng.mode);
      const maxAccDim = 720;
      let accW = Math.min(maxAccDim, Math.max(360, out?.width || 480));
      let accH = Math.round(accW / targetAspect);
      if (accH > maxAccDim) {
        accH = maxAccDim;
        accW = Math.round(accH * targetAspect);
      }
      accW = Math.max(160, accW);
      accH = Math.max(120, accH);

      if (!leSampleCanvasRef.current) leSampleCanvasRef.current = document.createElement('canvas');
      if (!lePreviewCanvasRef.current) lePreviewCanvasRef.current = document.createElement('canvas');
      leSampleCanvasRef.current.width = accW;
      leSampleCanvasRef.current.height = accH;
      lePreviewCanvasRef.current.width = accW;
      lePreviewCanvasRef.current.height = accH;

      leFinalizingRef.current = false;
      lePlanRef.current = plan;
      leLastSampleTimeRef.current = 0;
      leLastVideoTimeRef.current = -1;
      leLastProgressUiRef.current = 0;

      const isHwWaitOnly = !plan.usesComputationalAccumulation && plan.method === 'hardware';
      eng.leIsBulb = plan.isBulb;
      eng.leHardwareWaitOnly = isHwWaitOnly;

      if (!isHwWaitOnly) {
        leAccumulatorRef.current.start(
          accW,
          accH,
          eng.pro.longExposure.blendMode,
          eng.pro.longExposure.alignFrames
        );
      } else {
        leAccumulatorRef.current.reset();
      }

      comp.leActive = true;
      comp.leStart = performance.now();
      comp.leDurationMs = Math.max(65, plan.targetDurationMs);
      comp.leFrames = 0;

      setLeActive(true);
      setLeProgress({
        pct: 0,
        label: plan.isBulb ? 'BULB 0.0s' : `0.0s / ${plan.option.label}`,
        badge: plan.badge,
        isBulb: plan.isBulb,
        frames: 0,
      });
      triggerHaptic('video-start');
      triggerCaptureFlash('burst');
      playBeep(860, 0.05, 0.06);
      showToast(
        plan.isBulb
          ? `Bulb Shutter Open (${plan.badge})`
          : `Exposing ${plan.option.label} (${plan.badge})`
      );
    },
    [cancelLongExposure, finalizeLongExposure, getSourceDims, getTargetAspect, playBeep, showToast, triggerCaptureFlash]
  );

  const handleSelectShutterSpeed = useCallback(
    async (speedId: ShutterSpeedId) => {
      if (engineRef.current.computational.leActive) {
        cancelLongExposure();
      }
      setPro((p) => ({
        ...p,
        longExposure: { ...p.longExposure, duration: speedId },
      }));
      const opt = findShutterOption(speedId);
      const caps = engineRef.current.exposureCaps;
      if (engineRef.current.inputType === 'webcam' && webcamStreamRef.current) {
        const track = webcamStreamRef.current.getVideoTracks()[0];
        const hwRes = await applyHardwareShutterConstraint(track, opt, caps);
        hwExposureAppliedUsRef.current = hwRes.actualUs;
        if (speedId === 'auto') {
          scheduleHardwareExposureApply(cameraEvRef.current, aeLockedRef.current);
        }
      } else {
        hwExposureAppliedUsRef.current = null;
      }
      const plan = resolveExposurePlan(opt, caps);
      showToast(
        speedId === 'auto'
          ? 'Shutter: Auto'
          : `Shutter ${opt.label} · ${plan.badge}`
      );
    },
    [cancelLongExposure, scheduleHardwareExposureApply, showToast]
  );

  // ---------- Timed Burst Interval Capture & Video Generation ----------
  const releaseTimedBurstWakeLock = useCallback(() => {
    const wl = tbWakeLockRef.current;
    tbWakeLockRef.current = null;
    if (wl?.release) {
      void wl.release().catch(() => {});
    }
  }, []);

  const acquireTimedBurstWakeLock = useCallback(async () => {
    if (!tbConfigRef.current.keepScreenAwake) return;
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
      };
      if (nav.wakeLock?.request && !tbWakeLockRef.current) {
        tbWakeLockRef.current = await nav.wakeLock.request('screen');
      }
    } catch {
      // Wake Lock unavailable or disallowed
    }
  }, []);

  const clearTimedBurstTimers = useCallback(() => {
    if (tbTickerRef.current) {
      clearInterval(tbTickerRef.current);
      tbTickerRef.current = null;
    }
    if (tbCountdownRef.current) {
      clearInterval(tbCountdownRef.current);
      tbCountdownRef.current = null;
    }
    setTbCountdown(null);
  }, []);

  const generateTimedBurstVideo = useCallback(
    async (session: TimedBurstSession) => {
      clearTimedBurstTimers();
      releaseTimedBurstWakeLock();
      tbEncodeSessionRef.current = session;
      tbAbortEncodeRef.current = false;
      setTbStatus('generating');
      setTbStopDialogOpen(false);
      setTbEncodeError(null);
      setTbGeneratingOpen(true);
      setTbEncodeProgress({
        processedFrames: 0,
        totalFrames: session.capturedCount,
        percent: 2,
        estimatedRemainingSec: null,
        statusText: 'Loading frames...',
      });

      try {
        const frames = await listSessionFrames(session.id);
        if (frames.length === 0) {
          throw new Error('No captured frames were found for this Timed Burst session.');
        }

        const result = await encodeTimedBurstFramesToVideo({
          totalFrames: frames.length,
          fps: session.config.playbackFps,
          loadFrameBlob: async (idx) => {
            const rec = frames[idx - 1];
            if (!rec) throw new Error(`Missing captured frame #${idx}`);
            return rec.blob;
          },
          onProgress: (prog) => setTbEncodeProgress(prog),
          shouldAbort: () => tbAbortEncodeRef.current,
        });

        const nowDate = new Date();
        const seqNum = await getNextTimedBurstSequenceNumber(nowDate);
        const filename = formatTimedBurstFilename(nowDate, seqNum, result.extension);
        const videoId = `tb_vid_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const actualCaptureDurationSec = Math.max(
          0,
          Math.round((session.activeElapsedMs || 0) / 1000)
        );
        const filmCode =
          FILTER_CATALOG.find((f) => f.id === session.filmMode)?.code ||
          session.filmMode.toUpperCase();

        const persisted: PersistedTimedBurstVideo = {
          id: videoId,
          sessionId: session.id,
          filename,
          mimeType: result.mimeType,
          blob: result.blob,
          createdAt: Date.now(),
          width: result.width,
          height: result.height,
          sizeBytes: result.blob.size,
          totalFrames: frames.length,
          intervalSec: session.config.intervalSec,
          playbackFps: session.config.playbackFps,
          actualCaptureDurationSec,
          videoDurationSec: result.durationSec,
          encoderMethod: result.encoderMethod,
          filmCode,
        };

        await savePersistedTimedBurstVideo(persisted);
        await deleteSessionFramesAndSession(session.id);
        tbSessionRef.current = null;

        const videoUrl = URL.createObjectURL(result.blob);
        blobUrlsRef.current.add(videoUrl);

        const galleryItem: CaptureItem = {
          id: persisted.createdAt,
          timestamp: nowDate.toLocaleTimeString(),
          kind: 'video',
          primaryUrl: videoUrl,
          frames: [],
          isMotion: false,
          filmCode,
          videoModeTag: 'TIMED BURST',
          album: 'timed_burst',
          mimeType: result.mimeType,
          downloadFilename: filename,
          timedBurstMeta: {
            sessionId: session.id,
            persistedVideoId: videoId,
            totalFrames: frames.length,
            intervalSec: session.config.intervalSec,
            playbackFps: session.config.playbackFps,
            actualCaptureDurationSec,
            videoDurationSec: result.durationSec,
            width: result.width,
            height: result.height,
            fileSizeBytes: result.blob.size,
            encoderMethod: result.encoderMethod,
          },
        };
        addCapture(galleryItem);

        setTbGeneratingOpen(false);
        setTbStatus('completed');
        setTbCompletedVideo(persisted);
        setTbCompletedUrl(videoUrl);
        showToast(`Timed Burst saved (${frames.length}f → ${filename})`);
      } catch (err) {
        if (err instanceof TimedBurstCancelledError) {
          setTbGeneratingOpen(false);
          setTbStatus('paused');
          setTbStopDialogOpen(true);
          showToast('Video generation cancelled — frames kept safely');
          return;
        }
        setTbStatus('error');
        setTbEncodeError(err instanceof Error ? err.message : 'Unable to generate Timed Burst video.');
      }
    },
    [addCapture, clearTimedBurstTimers, releaseTimedBurstWakeLock, showToast]
  );

  const captureSingleTimedBurstFrame = useCallback(
    async (session: TimedBurstSession, targetMs: number, actualMs: number) => {
      if (tbCapturingFrameRef.current) return;
      const capCanvas = captureCanvasRef.current;
      if (!capCanvas) return;
      tbCapturingFrameRef.current = true;
      setTbStatus('saving');
      try {
        const eng = engineRef.current;
        const cfg = session.config;
        const useFlash =
          cfg.flashBehavior === 'on' || (cfg.flashBehavior === 'auto' && eng.avgSceneLum < 92);

        if (useFlash && eng.inputType === 'webcam' && eng.hardwareTorch.supported) {
          void setTrackTorch(true);
        }

        renderCleanExportFrame(capCanvas, useFlash, eng.facingMode === 'user');

        triggerHaptic('burst');
        if (useFlash) {
          if (eng.facingMode === 'user') {
            setRetinaFlashActive(true);
            setTimeout(() => setRetinaFlashActive(false), 140);
          } else {
            triggerCaptureFlash('burst');
          }
          if (eng.inputType === 'webcam' && eng.hardwareTorch.supported) {
            setTimeout(() => void setTrackTorch(false), 120);
          }
        } else {
          triggerCaptureFlash('burst');
        }

        if (cfg.captureSound) {
          playBeep(1080, 0.05, 0.06);
        }

        const blob = await new Promise<Blob | null>((resolve) =>
          capCanvas.toBlob(resolve, 'image/jpeg', 0.92)
        );
        if (!blob) throw new Error('Failed to encode burst frame');

        const nextIndex = session.capturedCount + 1;
        const driftMs = actualMs - targetMs;
        await saveBurstFrame({
          key: buildFrameStorageKey(session.id, nextIndex),
          sessionId: session.id,
          index: nextIndex,
          filename: buildFrameFilename(nextIndex),
          blob,
          mimeType: blob.type || 'image/jpeg',
          width: capCanvas.width,
          height: capCanvas.height,
          timestampMs: Date.now(),
          monotonicMs: actualMs,
          targetMs,
          driftMs,
        });

        session.capturedCount = nextIndex;
        session.frameTimestamps.push(Date.now());
        session.width = capCanvas.width;
        session.height = capCanvas.height;
        session.activeElapsedMs = tbBaseElapsedMsRef.current + (actualMs - tbSegmentStartMsRef.current);
        session.status = 'capturing';
        await saveSessionRecord({ ...session });

        tbSegmentFramesRef.current += 1;
        setTbCapturedCount(nextIndex);
        setTbElapsedSec(Math.round(session.activeElapsedMs / 1000));

        if (!cfg.unlimited && nextIndex >= cfg.frameCount) {
          void generateTimedBurstVideo(session);
        } else if (tbStatusRef.current !== 'paused' && tbStatusRef.current !== 'generating') {
          setTbStatus('capturing');
        }
      } catch (err) {
        clearTimedBurstTimers();
        releaseTimedBurstWakeLock();
        session.status = 'error';
        session.errorMessage = err instanceof Error ? err.message : 'Frame capture failed';
        await saveSessionRecord({ ...session }).catch(() => {});
        setTbStatus('error');
        showToast(session.errorMessage || 'Timed Burst frame error');
      } finally {
        tbCapturingFrameRef.current = false;
      }
    },
    [
      clearTimedBurstTimers,
      generateTimedBurstVideo,
      playBeep,
      releaseTimedBurstWakeLock,
      renderCleanExportFrame,
      setTrackTorch,
      showToast,
      triggerCaptureFlash,
    ]
  );

  const runTimedBurstSegmentTicker = useCallback(
    (session: TimedBurstSession, captureImmediately: boolean) => {
      clearTimedBurstTimers();
      void acquireTimedBurstWakeLock();
      const intervalMs = Math.max(1000, session.config.intervalSec * 1000);
      const startNow = performance.now();
      tbSegmentStartMsRef.current = startNow;
      tbSegmentFramesRef.current = 0;
      tbBaseElapsedMsRef.current = session.activeElapsedMs || 0;
      session.status = 'capturing';
      setTbStatus('capturing');

      if (captureImmediately) {
        void captureSingleTimedBurstFrame(session, startNow, startNow);
      }

      tbTickerRef.current = setInterval(() => {
        const s = tbSessionRef.current;
        if (!s || tbStatusRef.current === 'paused' || tbStatusRef.current === 'generating') return;
        const nowMs = performance.now();
        const framesDone = Math.max(1, tbSegmentFramesRef.current);
        const nextTargetMs = computeSegmentFrameTargetMs(tbSegmentStartMsRef.current, framesDone, intervalMs);
        const remSec = Math.max(0, (nextTargetMs - nowMs) / 1000);
        setTbNextFrameInSec(remSec);
        const elapsedMs = tbBaseElapsedMsRef.current + (nowMs - tbSegmentStartMsRef.current);
        setTbElapsedSec(Math.floor(elapsedMs / 1000));

        if (nowMs >= nextTargetMs - 18 && !tbCapturingFrameRef.current) {
          void captureSingleTimedBurstFrame(s, nextTargetMs, nowMs);
        }
      }, 100);
    },
    [acquireTimedBurstWakeLock, captureSingleTimedBurstFrame, clearTimedBurstTimers]
  );

  const startTimedBurstCapture = useCallback(
    async (resumeSession?: TimedBurstSession | null) => {
      const cfg = resumeSession ? resumeSession.config : tbConfigRef.current;
      const out = outCanvasRef.current;
      const w = out?.width || 640;
      const h = out?.height || 800;

      const session: TimedBurstSession = resumeSession
        ? { ...resumeSession, status: 'preparing', errorMessage: null }
        : {
            id: `tb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            createdAt: Date.now(),
            startedAt: Date.now(),
            completedAt: null,
            config: { ...cfg },
            status: 'preparing',
            capturedCount: 0,
            frameTimestamps: [],
            width: w,
            height: h,
            facingMode: engineRef.current.facingMode,
            filmMode: engineRef.current.mode,
            errorMessage: null,
            activeElapsedMs: 0,
          };

      tbSessionRef.current = session;
      setTbSettingsOpen(false);
      setTbStopDialogOpen(false);
      setTbRecoverSession(null);
      setTbCompletedVideo(null);
      setTbCompletedUrl(null);
      setTbCapturedCount(session.capturedCount);
      setTbTargetFrames(cfg.unlimited ? null : cfg.frameCount);
      setTbElapsedSec(Math.floor((session.activeElapsedMs || 0) / 1000));
      setTbNextFrameInSec(resumeSession ? cfg.intervalSec : 0);
      await saveSessionRecord({ ...session }).catch(() => {});

      const launchTicker = () => {
        runTimedBurstSegmentTicker(session, !resumeSession);
      };

      const timerSec = !resumeSession ? pro.timerSec : 0;
      if (timerSec > 0) {
        let rem = Math.max(1, Math.round(timerSec));
        session.status = 'countdown';
        setTbStatus('countdown');
        setTbCountdown(rem);
        playBeep(740, 0.07, 0.07);
        tbCountdownRef.current = setInterval(() => {
          rem -= 1;
          if (rem > 0) {
            setTbCountdown(rem);
            playBeep(rem === 1 ? 980 : 740, 0.07, 0.07);
          } else {
            if (tbCountdownRef.current) {
              clearInterval(tbCountdownRef.current);
              tbCountdownRef.current = null;
            }
            setTbCountdown(null);
            launchTicker();
          }
        }, 1000);
      } else {
        launchTicker();
      }
    },
    [playBeep, pro.timerSec, runTimedBurstSegmentTicker]
  );

  const pauseTimedBurstCapture = useCallback(() => {
    const s = tbSessionRef.current;
    if (!s) return;
    clearTimedBurstTimers();
    releaseTimedBurstWakeLock();
    const nowMs = performance.now();
    if (tbSegmentStartMsRef.current > 0) {
      s.activeElapsedMs = tbBaseElapsedMsRef.current + (nowMs - tbSegmentStartMsRef.current);
    }
    s.status = 'paused';
    setTbStatus('paused');
    void saveSessionRecord({ ...s }).catch(() => {});
  }, [clearTimedBurstTimers, releaseTimedBurstWakeLock]);

  const resumeTimedBurstCapture = useCallback(() => {
    const s = tbSessionRef.current;
    if (!s) return;
    setTbStopDialogOpen(false);
    runTimedBurstSegmentTicker(s, false);
  }, [runTimedBurstSegmentTicker]);

  const discardTimedBurstSession = useCallback(
    async (sessionOverride?: TimedBurstSession | null) => {
      const target = sessionOverride || tbSessionRef.current || tbEncodeSessionRef.current;
      clearTimedBurstTimers();
      releaseTimedBurstWakeLock();
      tbSessionRef.current = null;
      tbEncodeSessionRef.current = null;
      setTbStatus('idle');
      setTbStopDialogOpen(false);
      setTbGeneratingOpen(false);
      setTbRecoverSession(null);
      setTbCapturedCount(0);
      setTbElapsedSec(0);
      if (target) {
        await deleteSessionFramesAndSession(target.id).catch(() => {});
      }
      showToast('Timed Burst session discarded');
    },
    [clearTimedBurstTimers, releaseTimedBurstWakeLock, showToast]
  );

  // Restore persisted Timed Burst videos & check interrupted sessions on mount
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const persistedVideos = await listPersistedTimedBurstVideos();
        if (!active) return;
        if (persistedVideos.length > 0) {
          const restoredItems: CaptureItem[] = persistedVideos.map((v) => {
            const url = URL.createObjectURL(v.blob);
            blobUrlsRef.current.add(url);
            return {
              id: v.createdAt,
              timestamp: new Date(v.createdAt).toLocaleTimeString(),
              kind: 'video',
              primaryUrl: url,
              frames: [],
              isMotion: false,
              filmCode: v.filmCode || 'TB',
              videoModeTag: 'TIMED BURST',
              album: 'timed_burst',
              mimeType: v.mimeType,
              downloadFilename: v.filename,
              timedBurstMeta: {
                sessionId: v.sessionId,
                persistedVideoId: v.id,
                totalFrames: v.totalFrames,
                intervalSec: v.intervalSec,
                playbackFps: v.playbackFps,
                actualCaptureDurationSec: v.actualCaptureDurationSec,
                videoDurationSec: v.videoDurationSec,
                width: v.width,
                height: v.height,
                fileSizeBytes: v.sizeBytes,
                encoderMethod: v.encoderMethod,
              },
            };
          });
          setCaptures((prev) => {
            const seen = new Set(prev.map((c) => c.timedBurstMeta?.persistedVideoId).filter(Boolean));
            const merged = [
              ...restoredItems.filter((item) => !seen.has(item.timedBurstMeta?.persistedVideoId)),
              ...prev,
            ];
            return merged.slice(0, 20);
          });
        }

        const recoverable = await listRecoverableSessions();
        if (active && recoverable.length > 0) {
          setTbRecoverSession(recoverable[0]);
        }
      } catch {
        // IndexedDB unavailable in restricted contexts
      }
    })();
    return () => {
      active = false;
      clearTimedBurstTimers();
      releaseTimedBurstWakeLock();
    };
  }, [clearTimedBurstTimers, releaseTimedBurstWakeLock]);

  // Keep Android / mobile screen awake while camera or recording is active
  useEffect(() => {
    if (!cameraActive && !isRecording) return;
    let sentinel: { release?: () => Promise<void> } | null = null;
    let cancelled = false;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
    };
    const requestLock = async () => {
      if (cancelled || document.visibilityState !== 'visible' || !nav.wakeLock?.request) return;
      try {
        sentinel = await nav.wakeLock.request('screen');
      } catch {
        // Wake Lock unavailable
      }
    };
    void requestLock();
    const onVis = () => {
      if (document.visibilityState === 'visible' && !sentinel) {
        void requestLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release?.().catch(() => {});
    };
  }, [cameraActive, isRecording]);

  const handleShutterAction = useCallback(() => {
    const eng = engineRef.current;
    if (
      eng.inputType === 'idle' &&
      !isRecording &&
      tbStatusRef.current === 'idle' &&
      !panoStitcherRef.current.active &&
      !eng.computational.leActive
    ) {
      triggerHaptic('error');
      showToast('Allow camera access or import a photo first');
      return;
    }
    if (captureKind === 'video') {
      if (isRecording) stopVideoRecording();
      else void startVideoRecording();
      return;
    }

    if (eng.dialMode === 'timed_burst') {
      if (
        tbStatusRef.current === 'capturing' ||
        tbStatusRef.current === 'saving' ||
        tbStatusRef.current === 'preparing' ||
        tbStatusRef.current === 'paused'
      ) {
        triggerHaptic('tap');
        pauseTimedBurstCapture();
        setTbStopDialogOpen(true);
      } else if (tbStatusRef.current === 'countdown') {
        triggerHaptic('tap');
        clearTimedBurstTimers();
        if (tbSessionRef.current) {
          void deleteSessionFramesAndSession(tbSessionRef.current.id).catch(() => {});
          tbSessionRef.current = null;
        }
        setTbStatus('idle');
      } else {
        triggerHaptic('tap');
        void startTimedBurstCapture(null);
      }
      return;
    }

    if (eng.dialMode === 'pano') {
      if (panoStitcherRef.current.active) {
        finishPanorama();
      } else {
        startPanorama();
      }
      return;
    }

    if (eng.computational.leActive) {
      if (eng.leIsBulb) {
        finalizeLongExposure();
      }
      return;
    }

    const shutterOpt = findShutterOption(eng.pro.longExposure.duration);
    const plan = resolveExposurePlan(shutterOpt, eng.exposureCaps);
    const shouldRunTimedExposure =
      shutterOpt.id !== 'auto' &&
      (plan.usesComputationalAccumulation ||
        (plan.method === 'hardware' && (shutterOpt.seconds ?? 0) >= 0.15));

    const dispatchCapture = () => {
      if (shouldRunTimedExposure) {
        startLongExposure(plan);
      } else {
        const meta = buildCurrentExposureMeta();
        executeImmediateShutterCapture(meta, false);
      }
    };

    const timerSec = pro.timerSec;
    if (timerSec > 0) {
      triggerHaptic('tap');
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      let rem = Math.max(1, Math.round(timerSec));
      setCountdownVal(rem);
      playBeep(740, 0.07, 0.07);
      countdownTimerRef.current = setInterval(() => {
        rem--;
        if (rem > 0) {
          setCountdownVal(rem);
          playBeep(rem === 1 ? 980 : 740, 0.07, 0.07);
        } else {
          if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
          setCountdownVal(null);
          dispatchCapture();
        }
      }, 1000);
    } else {
      dispatchCapture();
    }
  }, [
    buildCurrentExposureMeta,
    captureKind,
    clearTimedBurstTimers,
    executeImmediateShutterCapture,
    finalizeLongExposure,
    finishPanorama,
    isRecording,
    pauseTimedBurstCapture,
    playBeep,
    pro.timerSec,
    startLongExposure,
    startPanorama,
    startTimedBurstCapture,
    startVideoRecording,
    stopVideoRecording,
  ]);

  const loadImageFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        showToast('Please select a valid image file');
        return;
      }
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          stopLiveWebcam('photo');
          const sc = srcCanvasRef.current;
          if (!sc) return;
          const maxDim = 960;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          sc.width = Math.max(32, Math.round(img.width * scale));
          sc.height = Math.max(32, Math.round(img.height * scale));
          const sctx = sc.getContext('2d', { willReadFrequently: true });
          sctx?.drawImage(img, 0, 0, sc.width, sc.height);
          engineRef.current.inputType = 'image';
          setCamErrorMsg(null);
          setCameraStatus('photo');
          const imgCaps = createDefaultCameraExposureCapabilities('image');
          engineRef.current.exposureCaps = imgCaps;
          setExposureCaps(imgCaps);
          hwExposureAppliedUsRef.current = null;
          setExposureStatus({ error: null, hardwareAppliedEv: null, hardwareMode: null });
          const pupils = detectPupils(sc);
          engineRef.current.eyes.lx = pupils.lx;
          engineRef.current.eyes.ly = pupils.ly;
          engineRef.current.eyes.rx = pupils.rx;
          engineRef.current.eyes.ry = pupils.ry;
          const fx = (pupils.lx + pupils.rx) * 0.5;
          const fy = (pupils.ly + pupils.ry) * 0.5;
          engineRef.current.focusCrop.sourceX = fx;
          engineRef.current.focusCrop.sourceY = fy;
          engineRef.current.focusCrop.anchorX = fx;
          engineRef.current.focusCrop.anchorY = fy;
          engineRef.current.focusCrop.effectiveFocus = { x: fx, y: fy };
          setPro((p) => ({ ...p, focusPoint: { x: fx, y: fy } }));
          syncCanvasDimensions();
          triggerMatrix('cascade');
          showToast(`Loaded ${file.name}`);
        };
        img.src = String(ev.target?.result || '');
      };
      reader.readAsDataURL(file);
    },
    [showToast, stopLiveWebcam, syncCanvasDimensions, triggerMatrix]
  );

  // Stable refs for mount-only camera loop & lifecycle handlers
  const loopDepsRef = useRef({
    executeImmediateShutterCapture,
    getSourceDims,
    getTargetAspect,
    notifyZoomListeners,
    startLiveWebcam,
    stopLiveWebcam,
    releaseWebcamStream,
    syncCanvasDimensions,
    syncTrackingHudNow,
    updatePanoPreviewUi,
  });
  loopDepsRef.current = {
    executeImmediateShutterCapture,
    getSourceDims,
    getTargetAspect,
    notifyZoomListeners,
    startLiveWebcam,
    stopLiveWebcam,
    releaseWebcamStream,
    syncCanvasDimensions,
    syncTrackingHudNow,
    updatePanoPreviewUi,
  };

  // Initialize offscreen buffers, saved prefs, demo portrait & 60fps loop
  useEffect(() => {
    srcCanvasRef.current = document.createElement('canvas');
    workCanvasRef.current = document.createElement('canvas');
    fxCanvasRef.current = document.createElement('canvas');
    effCanvasRef.current = document.createElement('canvas');
    captureCanvasRef.current = document.createElement('canvas');
    recCanvasRef.current = document.createElement('canvas');
    thumbCanvasRef.current = document.createElement('canvas');

    const vid = document.createElement('video');
    vid.playsInline = true;
    vid.muted = true;
    vid.autoplay = true;
    webcamVideoRef.current = vid;

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved.mode && FILTER_CATALOG.some((f) => f.id === saved.mode)) setMode(saved.mode);
        if (saved.styleId) setStyleId(saved.styleId);
        if (saved.wbPreset && WB_PRESETS[saved.wbPreset]) {
          setWbPreset(saved.wbPreset);
          setStudio((s) => ({
            ...s,
            wbKelvin: WB_PRESETS[saved.wbPreset].kelvin,
            wbTint: WB_PRESETS[saved.wbPreset].tint,
          }));
        }
        if (saved.viewfinderStyle || saved.retroShift || saved.isoGrain) {
          setPro((p) => ({
            ...p,
            viewfinderStyle: saved.viewfinderStyle || p.viewfinderStyle,
            retroShift: saved.retroShift || p.retroShift,
            retroShiftIntensity: typeof saved.retroShiftIntensity === 'number' ? saved.retroShiftIntensity : p.retroShiftIntensity,
            isoGrain: saved.isoGrain || p.isoGrain,
          }));
        }
      }
    } catch {
      // ignore storage errors
    }

    if (srcCanvasRef.current) {
      srcCanvasRef.current.width = 640;
      srcCanvasRef.current.height = 800;
    }
    loopDepsRef.current.syncCanvasDimensions();

    if (!hasRequestedInitialCamRef.current) {
      hasRequestedInitialCamRef.current = true;
      void loopDepsRef.current.startLiveWebcam('user');
    }

    const onResize = () => loopDepsRef.current.syncCanvasDimensions();
    window.addEventListener('resize', onResize);
    vid.addEventListener('loadedmetadata', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => loopDepsRef.current.syncCanvasDimensions());
      if (stageRef.current) ro.observe(stageRef.current);
      if (hudRef.current) ro.observe(hudRef.current);
    }

    let rafId = 0;
    const loop = (now: number) => {
      try {
        const eng = engineRef.current;
        const dt = Math.min(64, Math.max(1, now - eng.lastFrameTime));
        eng.lastFrameTime = now;

        eng.fpsFrames++;
        if (now - eng.fpsLastTime >= 500) {
          eng.lastFps = Math.max(1, Math.round((eng.fpsFrames * 1000) / (now - eng.fpsLastTime)));
          eng.fpsFrames = 0;
          eng.fpsLastTime = now;
        }

        const out = outCanvasRef.current;
        const srcC = srcCanvasRef.current;
        const workC = workCanvasRef.current;
        const fxC = fxCanvasRef.current;
        const effC = effCanvasRef.current;

        if (out && srcC && workC && fxC && effC && out.width > 0 && out.height > 0) {
          const outCtx = out.getContext('2d', { alpha: false });
          const workCtx = workC.getContext('2d', { willReadFrequently: true });
          const fxCtx = fxC.getContext('2d', { willReadFrequently: true });

          if (outCtx && workCtx && fxCtx) {
            const vidCheck = webcamVideoRef.current;
            const hasLiveVideoFrame =
              eng.inputType === 'webcam' && !!vidCheck && vidCheck.readyState >= 2 && vidCheck.videoWidth > 0;
            if (!hasLiveVideoFrame && eng.inputType !== 'image') {
              outCtx.fillStyle = '#000000';
              outCtx.fillRect(0, 0, out.width, out.height);
            } else {
            const { sw, sh } = loopDepsRef.current.getSourceDims();
            const sourceAspect = sw / Math.max(1, sh);
            const targetAspect = loopDepsRef.current.getTargetAspect(sw, sh, eng.pro.aspectRatio, eng.mode);
            const workW = Math.max(160, Math.min(340, Math.round(280 * Math.min(1.3, Math.max(0.65, targetAspect)))));
            const workH = Math.max(120, Math.round(workW / targetAspect));
            if (workC.width !== workW || workC.height !== workH) {
              workC.width = workW;
              workC.height = workH;
            }
            if (fxC.width !== workW || fxC.height !== workH) {
              fxC.width = workW;
              fxC.height = workH;
            }

            const fc = eng.focusCrop;
            let baseCropW = sw;
            let baseCropH = sh;
            if (sourceAspect > targetAspect) {
              baseCropW = sh * targetAspect;
            } else if (sourceAspect < targetAspect) {
              baseCropH = sw / targetAspect;
            }
            const baseCropX = (sw - baseCropW) * 0.5;
            const baseCropY = (sh - baseCropH) * 0.5;

            const ft = faceTrackRef.current;
            const mp = mpTrackersRef.current;
            const vidEl = webcamVideoRef.current;
            const isWebcamReady = eng.inputType === 'webcam' && vidEl && vidEl.readyState >= 2 && vidEl.videoWidth > 0;

            // Asynchronous non-blocking face & pinch tracking off the preview thread (latest-frame-wins)
            if (isWebcamReady && vidEl) {
              ft.vcam.setFrameSize(sw, sh);
              const hasNewVideoFrame = vidEl.currentTime !== ft.lastVideoTime;
              const detNow = performance.now();
              if (
                hasNewVideoFrame &&
                detNow - ft.lastDetectAt >= 30 &&
                mp &&
                mp.status === 'ready' &&
                !mp.isBusy
              ) {
                const submitted = mp.submitFrame(vidEl, {
                  lockBox: ft.lock.active ? ft.lock.box : null,
                  lockEpoch: ft.lockEpoch,
                  lastLockMissed: ft.lastLockMissed,
                  handActive: ft.pinch.engaged || detNow - ft.lastHandSeenAt < 600,
                  nowMs: detNow,
                });
                if (submitted) {
                  ft.lastVideoTime = vidEl.currentTime;
                  ft.lastDetectAt = detNow;
                }
              } else if (!ft.lock.active) {
                ft.hand = null;
                ft.pinch.reset();
                ft.vcam.user = 1.0;
              }

              const following = ft.autoFrame && ft.lock.active && ft.lock.lost <= ft.holdFrames;
              const dtSec = clamp(dt / 1000, 0.001, 0.1);
              ft.vcam.update(following ? ft.lock.box : null, dtSec);
            }

            if (now - ft.lastHudSyncAt >= 100) {
              ft.lastHudSyncAt = now;
              syncTrackingHudNow();
              if (
                ft.lock.active &&
                !pinchTouchRef.current.active &&
                !liveZoomActiveRef.current &&
                Math.abs(ft.vcam.zoom - lastNotifiedVcamZoomRef.current) >= 0.03
              ) {
                lastNotifiedVcamZoomRef.current = ft.vcam.zoom;
                loopDepsRef.current.notifyZoomListeners(ft.vcam.zoom, true);
              }
            }

            const vcamOwnsCrop =
              isWebcamReady &&
              ((ft.autoFrame && ft.lock.active) ||
                ft.vcam.zoom > 1.005 ||
                Math.abs(ft.vcam.cx.vel) > 0.5 ||
                Math.abs(ft.vcam.cy.vel) > 0.5);

            const isMirrored = eng.inputType === 'webcam' && eng.facingMode === 'user';
            let cropW: number;
            let cropH: number;
            let cropX: number;
            let cropY: number;

            if (vcamOwnsCrop) {
              const vc = ft.vcam.cropFloat();
              const vcAspect = vc.w / Math.max(1, vc.h);
              if (vcAspect > targetAspect) {
                cropH = vc.h;
                cropW = cropH * targetAspect;
              } else {
                cropW = vc.w;
                cropH = cropW / targetAspect;
              }
              cropX = clamp(vc.x + (vc.w - cropW) * 0.5, 0, Math.max(0, sw - cropW));
              cropY = clamp(vc.y + (vc.h - cropH) * 0.5, 0, Math.max(0, sh - cropH));
            } else {
              const activeZoom = liveZoomRef.current;
              const isCenteredAnchor = Math.hypot(fc.anchorX - 0.5, fc.anchorY - 0.5) <= 0.08;
              const appliedHwZoom = zoomQueueRef.current.lastApplied ?? 1.0;
              const hwCovered =
                eng.inputType === 'webcam' && eng.hardwareZoom.supported && isCenteredAnchor
                  ? clamp(appliedHwZoom, eng.hardwareZoom.min, eng.hardwareZoom.max)
                  : 1.0;
              const digitalZoom = Math.max(1.0, activeZoom / Math.max(0.1, hwCovered));
              cropW = baseCropW / digitalZoom;
              cropH = baseCropH / digitalZoom;
              const anchorPxX = baseCropX + fc.anchorX * baseCropW;
              const anchorPxY = baseCropY + fc.anchorY * baseCropH;
              cropX = Math.max(baseCropX, Math.min(baseCropX + baseCropW - cropW, anchorPxX - cropW * 0.5));
              cropY = Math.max(baseCropY, Math.min(baseCropY + baseCropH - cropH, anchorPxY - cropH * 0.5));
            }

            fc.lastCropX = cropX;
            fc.lastCropY = cropY;
            fc.lastCropW = cropW;
            fc.lastCropH = cropH;
            fc.lastBaseX = baseCropX;
            fc.lastBaseY = baseCropY;
            fc.lastBaseW = baseCropW;
            fc.lastBaseH = baseCropH;
            fc.lastMirrored = isMirrored;

            let focusPxX = baseCropX + fc.sourceX * baseCropW;
            let focusPxY = baseCropY + fc.sourceY * baseCropH;
            if (isWebcamReady && ft.lock.active && ft.lock.box) {
              const [lcx, lcy] = center(ft.lock.box);
              focusPxX = lcx;
              focusPxY = lcy;
              fc.sourceX = clamp((lcx - baseCropX) / Math.max(1, baseCropW), 0.02, 0.98);
              fc.sourceY = clamp((lcy - baseCropY) / Math.max(1, baseCropH), 0.02, 0.98);
            }
            const projX = (focusPxX - cropX) / Math.max(1, cropW);
            const projY = (focusPxY - cropY) / Math.max(1, cropH);
            const effFocus = {
              x: Math.max(0.02, Math.min(0.98, isMirrored ? 1 - projX : projX)),
              y: Math.max(0.02, Math.min(0.98, projY)),
            };
            fc.effectiveFocus = effFocus;

            if (isWebcamReady && vidEl) {
              fxCtx.save();
              if (isMirrored) {
                fxCtx.translate(workW, 0);
                fxCtx.scale(-1, 1);
              }
              fxCtx.drawImage(vidEl, cropX, cropY, cropW, cropH, 0, 0, workW, workH);
              fxCtx.restore();
            } else {
              fxCtx.drawImage(srcC, cropX, cropY, cropW, cropH, 0, 0, workW, workH);
            }

            // Full-resolution Long Exposure Accumulation & Live Progressive Preview
            if (eng.computational.leActive) {
              const elapsed = now - eng.computational.leStart;
              const acc = leAccumulatorRef.current;

              if (!eng.leHardwareWaitOnly) {
                const vid = webcamVideoRef.current;
                const isWebcam = eng.inputType === 'webcam' && vid && vid.readyState >= 2;
                const vidTimeChanged = isWebcam ? vid.currentTime !== leLastVideoTimeRef.current : false;
                const timeElapsedSinceSample = now - leLastSampleTimeRef.current;
                const shouldSample =
                  acc.frameCount === 0 ||
                  (isWebcam ? vidTimeChanged || timeElapsedSinceSample >= 50 : timeElapsedSinceSample >= 36);

                if (shouldSample && leSampleCanvasRef.current) {
                  const scAcc = leSampleCanvasRef.current;
                  const sCtxAcc = scAcc.getContext('2d', { willReadFrequently: true });
                  if (sCtxAcc) {
                    sCtxAcc.save();
                    if (isMirrored && isWebcam) {
                      sCtxAcc.translate(scAcc.width, 0);
                      sCtxAcc.scale(-1, 1);
                    }
                    if (isWebcam && vid) {
                      sCtxAcc.drawImage(vid, cropX, cropY, cropW, cropH, 0, 0, scAcc.width, scAcc.height);
                    } else {
                      sCtxAcc.drawImage(srcC, cropX, cropY, cropW, cropH, 0, 0, scAcc.width, scAcc.height);
                    }
                    sCtxAcc.restore();
                    if (isWebcam && vid) leLastVideoTimeRef.current = vid.currentTime;
                    leLastSampleTimeRef.current = now;
                    const accImg = sCtxAcc.getImageData(0, 0, scAcc.width, scAcc.height);
                    acc.pushFrame(accImg.data);
                    eng.computational.leFrames = acc.frameCount;

                    if (lePreviewCanvasRef.current && acc.frameCount > 0) {
                      const prevCanvas = lePreviewCanvasRef.current;
                      const pCtx = prevCanvas.getContext('2d', { willReadFrequently: true });
                      if (pCtx) {
                        const pImg = pCtx.createImageData(prevCanvas.width, prevCanvas.height);
                        acc.renderComposite(pImg.data, elapsed);
                        pCtx.putImageData(pImg, 0, 0);
                      }
                    }
                  }
                }

                if (lePreviewCanvasRef.current && acc.frameCount > 0) {
                  fxCtx.drawImage(lePreviewCanvasRef.current, 0, 0, workW, workH);
                }
              }

              if (now - leLastProgressUiRef.current >= 75) {
                leLastProgressUiRef.current = now;
                const plan = lePlanRef.current;
                const dur = Math.max(1, eng.computational.leDurationMs);
                setLeProgress({
                  pct: eng.leIsBulb ? Math.min(100, ((elapsed % 4000) / 4000) * 100) : Math.min(100, (elapsed / dur) * 100),
                  label: eng.leIsBulb
                    ? `BULB ${(elapsed / 1000).toFixed(1)}s`
                    : `${(elapsed / 1000).toFixed(1)}s / ${plan?.option.label || ''}`,
                  badge: plan?.badge || 'COMP',
                  isBulb: eng.leIsBulb,
                  frames: acc.frameCount,
                });
              }

              const readyToFinish =
                !eng.leIsBulb &&
                elapsed >= eng.computational.leDurationMs &&
                (eng.leHardwareWaitOnly || acc.frameCount >= 2);
              const bulbTimedOut = eng.leIsBulb && elapsed >= 60000;
              if (readyToFinish || bulbTimedOut) {
                leFinalizeRef.current?.();
              }
            }

            const rawImg = fxCtx.getImageData(0, 0, workW, workH);
            const sData = rawImg.data;
            let outImg = workImgRef.current;
            if (!outImg || outImg.width !== workW || outImg.height !== workH) {
              outImg = workCtx.createImageData(workW, workH);
              workImgRef.current = outImg;
            }
            const oData = outImg.data;

            // Living Eye Gaze & Blink update
            const E = eng.eyes;
            if (eng.studio.followCursor) {
              E.targetX = E.cursorX;
              E.targetY = E.cursorY;
            } else if (eng.studio.autoGlance && now > E.nextGlanceAt) {
              E.targetX = (Math.random() - 0.5) * 1.6;
              E.targetY = (Math.random() - 0.5) * 1.1;
              E.nextGlanceAt = now + 1400 + Math.random() * 2400;
            } else if (!eng.studio.autoGlance && !eng.studio.followCursor) {
              E.targetX = 0;
              E.targetY = 0;
            }

            const lerpSpeed = Math.min(1, dt * 0.0085);
            E.gazeX += (E.targetX - E.gazeX) * lerpSpeed;
            E.gazeY += (E.targetY - E.gazeY) * lerpSpeed;

            if (eng.studio.blinkRate > 0.01) {
              if (!E.blinking && now > E.nextBlinkAt) {
                E.blinking = true;
                E.blinkStart = now;
              }
              if (E.blinking) {
                const elapsed = now - E.blinkStart;
                if (elapsed >= 190) {
                  E.blinking = false;
                  E.blink = 0;
                  E.nextBlinkAt = now + (2400 + Math.random() * 3200) / eng.studio.blinkRate;
                } else {
                  E.blink = Math.sin((elapsed / 190) * Math.PI);
                }
              }
            }

            const gazeAmpX = E.gazeX * eng.studio.gazeRange * 0.016;
            const gazeAmpY = E.gazeY * eng.studio.gazeRange * 0.011;
            const useEyeWarp =
              !eng.computational.leActive &&
              eng.inputType !== 'webcam' &&
              (Math.abs(gazeAmpX) > 1e-5 || Math.abs(gazeAmpY) > 1e-5 || E.blink > 0.01);

            const eyeLxWork = (E.lx * sw - cropX) / Math.max(1, cropW);
            const eyeLyWork = (E.ly * sh - cropY) / Math.max(1, cropH);
            const eyeRxWork = (E.rx * sw - cropX) / Math.max(1, cropW);
            const eyeRyWork = (E.ry * sh - cropY) / Math.max(1, cropH);
            const eyeRadiusWork = E.radius * (baseCropW / Math.max(1, cropW));

            let lumAccum = 0;
            let lumSamples = 0;

            if (!useEyeWarp) {
              oData.set(sData);
              if (eng.style !== 'standard' && eng.mode !== 'original') {
                applyPhotographicStyleInPlace(oData, eng.style);
              }
              for (let i = 0; i < oData.length; i += 64) {
                lumAccum += 0.299 * oData[i] + 0.587 * oData[i + 1] + 0.114 * oData[i + 2];
                lumSamples++;
              }
            } else {
              for (let y = 0; y < workH; y++) {
                const v = y / workH;
                for (let x = 0; x < workW; x++) {
                  const u = x / workW;
                  const p = y * workW + x;
                  const dst = p * 4;
                  let su = u;
                  let sv = v;

                  const warpEye = (cx: number, cy: number) => {
                    const dx = u - cx;
                    const dy = (v - cy) * 1.35;
                    const d = Math.hypot(dx, dy);
                    if (d < eyeRadiusWork) {
                      const falloff = Math.cos((d / eyeRadiusWork) * Math.PI * 0.5);
                      const w2 = falloff * falloff;
                      su -= gazeAmpX * w2;
                      sv -= gazeAmpY * w2;
                      if (E.blink > 0.01) sv = cy + (sv - cy) / Math.max(0.08, 1 - E.blink * 0.88 * w2);
                    }
                  };
                  warpEye(eyeLxWork, eyeLyWork);
                  warpEye(eyeRxWork, eyeRyWork);

                  const sx = Math.max(0, Math.min(workW - 1, Math.round(su * (workW - 1))));
                  const sy = Math.max(0, Math.min(workH - 1, Math.round(sv * (workH - 1))));
                  const sIdx = (sy * workW + sx) * 4;
                  let r = sData[sIdx];
                  let g = sData[sIdx + 1];
                  let b = sData[sIdx + 2];

                  if ((p & 15) === 0) {
                    lumAccum += 0.299 * r + 0.587 * g + 0.114 * b;
                    lumSamples++;
                  }

                  if (eng.style !== 'standard' && eng.mode !== 'original') {
                    [r, g, b] = applyPhotographicStyle(r, g, b, eng.style);
                  }

                  oData[dst] = r < 0 ? 0 : r > 255 ? 255 : r;
                  oData[dst + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
                  oData[dst + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
                  oData[dst + 3] = 255;
                }
              }
            }
            eng.avgSceneLum = lumSamples > 0 ? lumAccum / lumSamples : 120;

            const effLight = eng.hdrEnabled
              ? {
                  ...eng.light,
                  shadows: Math.min(100, eng.light.shadows + 32),
                  highlights: Math.max(-100, eng.light.highlights - 24),
                }
              : eng.light;
            const effDetail = eng.hdrEnabled
              ? {
                  ...eng.detail,
                  clarity: Math.min(100, eng.detail.clarity + 16),
                }
              : eng.detail;

            const effPro =
              effFocus.x === eng.pro.focusPoint.x && effFocus.y === eng.pro.focusPoint.y
                ? eng.pro
                : { ...eng.pro, focusPoint: effFocus };

            applyStudioGradingAndDetail(oData, workW, workH, now, {
              light: effLight,
              color: eng.color,
              detail: effDetail,
              fx: eng.fx,
              wbKelvin: eng.studio.wbKelvin,
              wbTint: eng.studio.wbTint,
              focusPoint: effFocus,
              focusMode: eng.pro.focusMode,
            });

            const shiftMeta =
              eng.mode === 'original'
                ? { gateX: 0, gateY: 0, meterShift: 0 }
                : applyRetroShiftPixelPass(
                    oData,
                    workW,
                    workH,
                    now,
                    eng.pro.retroShift,
                    eng.pro.retroShiftIntensity
                  );

            applyCinemaProPreEffects(oData, workW, workH, now, effPro, eng.computational);

            workCtx.putImageData(outImg, 0, 0);

            const w = out.width;
            const h = out.height;
            outCtx.save();
            if (shiftMeta.gateX !== 0 || shiftMeta.gateY !== 0) {
              outCtx.translate(shiftMeta.gateX, shiftMeta.gateY);
            }

            if (['mono', 'phosphor', 'amber', 'invert', 'braille'].includes(eng.mode)) {
              renderAsciiAndBrailleModes(
                outCtx,
                workC,
                w,
                h,
                eng.mode,
                eng.studio.density,
                eng.studio.contrast,
                eng.studio.noiseGate
              );
            } else {
              renderVisualModes(outCtx, workC, fxC, effC, w, h, eng.mode, now, effFocus);
            }

            applyPostOverlaysAndCinemaFx(outCtx, out, w, h, now, eng.fx, effPro);
            outCtx.restore();

            // Write clean graded video frame (strictly pre-viewfinder/tracking markers) for Video/Slo-Mo/Time-Lapse recording
            if (eng.isRecording && recCanvasRef.current) {
              const recC = recCanvasRef.current;
              if (recC.width !== w || recC.height !== h) {
                recC.width = w;
                recC.height = h;
              }
              const recCtx = recC.getContext('2d', { alpha: false });
              if (recCtx) {
                recCtx.drawImage(out, 0, 0);
                if (effPro.burnGuides) {
                  const activeCamEv =
                    eng.inputType === 'webcam' && eng.exposureCaps.exposureCompensationSupported
                      ? eng.cameraEv
                      : 0;
                  renderAnalogViewfinderAndGuides(
                    recCtx,
                    w,
                    h,
                    now,
                    effPro,
                    activeCamEv + eng.light.exposure + shiftMeta.meterShift,
                    eng.avgSceneLum,
                    true,
                    true
                  );
                }
              }
            }

            // Feed clean graded canvas (pre-guides) to active Panorama stitcher
            if (panoStitcherRef.current.active && now - panoLastFeedRef.current >= 85) {
              panoLastFeedRef.current = now;
              const pRes = panoStitcherRef.current.processFrame(out, false);
              if (pRes.stitched) {
                updatePanoPreviewUi(pRes.progressPct);
                if (panoStitcherRef.current.stitchedW >= panoStitcherRef.current.maxW - 12) {
                  panoFinishRef.current?.();
                }
              }
            }

            // Sample Motion Photo pre-shutter frames strictly when in MOTION PHOTO mode (skip during active zoom/pinch gestures)
            const motionBuffering =
              eng.dialMode === 'motion_photo' &&
              !eng.isRecording &&
              !liveZoomActiveRef.current &&
              !pinchTouchRef.current.active;
            if (motionBuffering && now - eng.lastRingSample >= 160) {
              eng.lastRingSample = now;
              const tc = thumbCanvasRef.current;
              if (tc) {
                const sc = Math.min(1, 200 / Math.max(w, h));
                tc.width = Math.max(64, Math.round(w * sc));
                tc.height = Math.max(64, Math.round(h * sc));
                const tctx = tc.getContext('2d', { alpha: false });
                if (tctx) {
                  tctx.drawImage(out, 0, 0, tc.width, tc.height);
                  const frameUrl = tc.toDataURL('image/jpeg', 0.68);
                  eng.motionRing.push(frameUrl);
                  if (eng.motionRing.length > 12) eng.motionRing.shift();
                }
              }
            }

            if (eng.postBurst && eng.postBurst.remaining > 0 && now - eng.postBurst.lastTick >= 85) {
              eng.postBurst.lastTick = now;
              eng.postBurst.remaining -= 1;
              const burstId = eng.postBurst.captureId;
              const tc = thumbCanvasRef.current;
              if (tc) {
                const sc = Math.min(1, 320 / Math.max(w, h));
                tc.width = Math.max(64, Math.round(w * sc));
                tc.height = Math.max(64, Math.round(h * sc));
                const tctx = tc.getContext('2d', { alpha: false });
                if (tctx) {
                  tctx.drawImage(out, 0, 0, tc.width, tc.height);
                  const postFrame = tc.toDataURL('image/jpeg', 0.78);
                  setCaptures((prev) =>
                    prev.map((c) => (c.id === burstId ? { ...c, frames: [...c.frames, postFrame], isMotion: true } : c))
                  );
                }
              }
              if (eng.postBurst.remaining <= 0) {
                eng.postBurst = null;
              }
            }

            // Render Viewfinder + IRE False Colour + Grids (live viewport only)
            const activeCamEvHud =
              eng.inputType === 'webcam' && eng.exposureCaps.exposureCompensationSupported
                ? eng.cameraEv
                : 0;
            renderAnalogViewfinderAndGuides(
              outCtx,
              w,
              h,
              now,
              effPro,
              activeCamEvHud + eng.light.exposure + shiftMeta.meterShift,
              eng.avgSceneLum,
              eng.isRecording,
              false
            );

            // Blackmagic Pro Video Scopes (Viewfinder-only: Focus Peaking, Exposure Zebras, Live Histogram)
            const isCinemaDial =
              eng.dialMode === 'video' || eng.dialMode === 'slomo' || eng.dialMode === 'timelapse';
            if (isCinemaDial) {
              renderFocusPeakingAndZebras(outCtx, workC, w, h, now, effPro.cinemaVideo);
              if (effPro.cinemaVideo.showHistogram && histCanvasRef.current && now - histLastDrawRef.current >= 85) {
                histLastDrawRef.current = now;
                drawLiveHistogram(histCanvasRef.current, workC);
              }
            }

            // Matrix overlay
            if (eng.studio.matrixMode !== 'off' && eng.matrix.activeType !== 'idle') {
              const fontSize = Math.max(11, Math.floor(w / Math.max(24, eng.matrix.cols)));
              const rows = Math.ceil(h / fontSize) + 2;
              outCtx.save();
              outCtx.font = `bold ${fontSize}px monospace`;
              outCtx.textBaseline = 'top';
              let allDone = true;
              const stepScale = dt / 16.67;
              for (let c = 0; c < eng.matrix.cols; c++) {
                const d = eng.matrix.drops[c];
                if (!d) continue;
                d.y += d.speed * stepScale;
                const headRow = Math.floor(d.y);
                if (eng.matrix.activeType === 'cascade' && headRow - d.len > rows) continue;
                allDone = false;
                if (eng.matrix.activeType === 'stream' && headRow - d.len > rows) {
                  d.y = -Math.random() * 12;
                }
                const x = c * fontSize;
                for (let k = 0; k < d.len; k++) {
                  const r = headRow - k;
                  if (r < 0 || r > rows) continue;
                  const ch = MATRIX_CHARS[(c * 17 + r * 31 + Math.floor(now / 60)) % MATRIX_CHARS.length];
                  const alpha = Math.max(0, 1 - k / d.len);
                  outCtx.fillStyle = k === 0 ? 'rgba(242,236,225,0.95)' : `rgba(232,155,60,${alpha * 0.65})`;
                  outCtx.fillText(ch, x, r * fontSize);
                }
              }
              outCtx.restore();
              if (eng.matrix.activeType === 'cascade' && allDone) {
                eng.matrix.activeType = 'idle';
              }
            }

            // Viewfinder-only Tracking Debug Overlay (never captured into Video / Still / Panorama)
            if (ft.debugOverlay && isWebcamReady) {
              const mapRawX = (rx: number) => {
                const u = (rx - cropX) / Math.max(1, cropW);
                return (isMirrored ? 1 - u : u) * w;
              };
              const mapRawY = (ry: number) => ((ry - cropY) / Math.max(1, cropH)) * h;

              outCtx.save();
              for (const t of ft.tracks) {
                const isLocked = ft.lock.active && t.id === ft.lock.id;
                const pxA = mapRawX(t.box[0]);
                const pxB = mapRawX(t.box[2]);
                const x1 = Math.min(pxA, pxB);
                const y1 = mapRawY(t.box[1]);
                const bw = Math.abs(pxB - pxA);
                const bh = Math.max(4, mapRawY(t.box[3]) - y1);

                outCtx.strokeStyle = isLocked ? '#4ade80' : '#d4d4d8';
                outCtx.lineWidth = isLocked ? 2.5 : 1.25;
                outCtx.strokeRect(x1, y1, bw, bh);

                const tag = isLocked ? `#${t.id} LOCKED` : `#${t.id}`;
                outCtx.font = '600 11px "IBM Plex Mono", monospace';
                const tw = outCtx.measureText(tag).width + 8;
                const tyTag = Math.max(16, y1 - 4);
                outCtx.fillStyle = 'rgba(0, 0, 0, 0.78)';
                outCtx.fillRect(x1, tyTag - 13, tw, 15);
                outCtx.fillStyle = isLocked ? '#4ade80' : '#e4e4e7';
                outCtx.fillText(tag, x1 + 4, tyTag - 2);
              }

              if (ft.lock.active && ft.lock.lost > 0 && ft.lock.box) {
                const pxA = mapRawX(ft.lock.box[0]);
                const pxB = mapRawX(ft.lock.box[2]);
                const x1 = Math.min(pxA, pxB);
                const y1 = mapRawY(ft.lock.box[1]);
                outCtx.save();
                outCtx.setLineDash([4, 4]);
                outCtx.strokeStyle = '#facc15';
                outCtx.lineWidth = 1.5;
                outCtx.strokeRect(x1, y1, Math.abs(pxB - pxA), Math.max(4, mapRawY(ft.lock.box[3]) - y1));
                outCtx.restore();
              }

              if (ft.hand && ft.hand.length >= 21) {
                const handColor = ft.pinch.engaged ? '#22d3ee' : '#e4e4e7';
                const pts = ft.hand.map((pt) => [mapRawX(pt[0]), mapRawY(pt[1])] as const);
                outCtx.strokeStyle = handColor;
                outCtx.lineWidth = 2;
                outCtx.beginPath();
                outCtx.moveTo(pts[4][0], pts[4][1]);
                outCtx.lineTo(pts[8][0], pts[8][1]);
                outCtx.stroke();

                for (let idx = 0; idx < pts.length; idx++) {
                  const [hx, hy] = pts[idx];
                  outCtx.fillStyle = idx === 4 || idx === 8 ? '#facc15' : handColor;
                  outCtx.beginPath();
                  outCtx.arc(hx, hy, idx === 4 || idx === 8 ? 4 : 2.5, 0, Math.PI * 2);
                  outCtx.fill();
                }
              }

              const zoomNow = (vcamOwnsCrop ? ft.vcam.zoom : eng.pro.zoom).toFixed(2);
              const stateText = ft.lock.active
                ? ft.lock.lost > 0
                  ? `SEARCHING (${ft.lock.lost})`
                  : `LOCKED #${ft.lock.id}`
                : `FACES ${ft.tracks.length}`;
              const pinchTag = ft.pinch.engaged ? ' | PINCH' : ft.hand ? ' | HAND' : '';
              const hudText = `${stateText} | ZOOM ${zoomNow}x | ${eng.lastFps} FPS | AUTO ${
                ft.autoFrame ? 'ON' : 'OFF'
              }${pinchTag}`;
              outCtx.font = '600 11px "IBM Plex Mono", monospace';
              const hw = outCtx.measureText(hudText).width + 14;
              outCtx.fillStyle = 'rgba(0, 0, 0, 0.78)';
              outCtx.fillRect(8, 8, hw, 20);
              outCtx.fillStyle = '#22d3ee';
              outCtx.fillText(hudText, 15, 21);
              outCtx.restore();
            }
          }
          }
        }
      } catch (err) {
        console.error('Render guard:', err);
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    const onVisibilityOrPageHide = () => {
      if (document.hidden) {
        if (!engineRef.current.isRecording && cameraStatusRef.current === 'active') {
          wasAutoPausedForBgRef.current = true;
          loopDepsRef.current.releaseWebcamStream(true);
        }
      } else if (wasAutoPausedForBgRef.current && cameraStatusRef.current !== 'photo') {
        wasAutoPausedForBgRef.current = false;
        void loopDepsRef.current.startLiveWebcam();
      }
    };

    const onPageHide = () => {
      if (cameraStatusRef.current === 'active') {
        wasAutoPausedForBgRef.current = true;
        loopDepsRef.current.releaseWebcamStream(true);
      }
    };

    const onAndroidLifecycle = (ev: Event) => {
      const detail = (ev as CustomEvent<{ state?: 'resume' | 'pause'; cameraGranted?: boolean }>).detail;
      if (!detail) return;
      if (detail.state === 'pause') {
        if (!engineRef.current.isRecording && cameraStatusRef.current === 'active') {
          wasAutoPausedForBgRef.current = true;
          loopDepsRef.current.releaseWebcamStream(true);
        }
      } else if (detail.state === 'resume') {
        if (cameraStatusRef.current === 'photo') return;
        if (
          wasAutoPausedForBgRef.current ||
          (detail.cameraGranted && cameraStatusRef.current !== 'active')
        ) {
          wasAutoPausedForBgRef.current = false;
          void loopDepsRef.current.startLiveWebcam();
        }
      }
    };

    document.addEventListener('visibilitychange', onVisibilityOrPageHide);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('asciicam:android-lifecycle', onAndroidLifecycle);

    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibilityOrPageHide);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('asciicam:android-lifecycle', onAndroidLifecycle);
      window.removeEventListener('resize', onResize);
      vid.removeEventListener('loadedmetadata', onResize);
      ro?.disconnect();
      if (recTimerRef.current) clearInterval(recTimerRef.current);
      if (timelapseTimerRef.current) clearInterval(timelapseTimerRef.current);
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (focusHudTimerRef.current) clearTimeout(focusHudTimerRef.current);
      if (captureFlashTimerRef.current) clearTimeout(captureFlashTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }
      for (const u of blobUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      blobUrlsRef.current.clear();
      mpTrackersRef.current?.dispose();
      loopDepsRef.current.releaseWebcamStream(true);
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName || '';
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return;
      const keyLower = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        handleShutterAction();
      } else if (e.key === '[' || e.key === ']') {
        const idx = Math.max(0, FILTER_CATALOG.findIndex((f) => f.id === mode));
        const delta = e.key === '[' ? -1 : 1;
        const next = FILTER_CATALOG[(idx + delta + FILTER_CATALOG.length) % FILTER_CATALOG.length];
        selectFilmMode(next.id);
      } else if (keyLower === 'g') {
        setPro((p) => ({ ...p, gridThirds: !p.gridThirds }));
      } else if (keyLower === 'i') {
        setPro((p) => ({ ...p, falseColor: !p.falseColor }));
      } else if (keyLower === 'c') {
        unlockTrackedSubject();
      } else if (keyLower === 'l') {
        lockLargestSubject();
      } else if (keyLower === 'a') {
        toggleAutoFrameMode();
      } else if (e.key === '=' || e.key === '+') {
        adjustVirtualZoomStep(1.15);
      } else if (e.key === '-' || e.key === '_') {
        adjustVirtualZoomStep(1 / 1.15);
      } else if (e.key === '0') {
        resetVirtualZoom();
      } else if (keyLower === 'h') {
        toggleDebugOverlayMode();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    adjustVirtualZoomStep,
    handleShutterAction,
    lockLargestSubject,
    mode,
    resetVirtualZoom,
    showToast,
    toggleAutoFrameMode,
    toggleDebugOverlayMode,
    unlockTrackedSubject,
  ]);

  // Continuous smooth ISO grain mapping
  const handleChangeIso = (iso: number) => {
    const rounded = Math.max(100, Math.min(3200, Math.round(iso)));
    setPro((p) => ({ ...p, isoGrain: rounded }));
    setFx((f) => ({ ...f, grain: computeGrainFromIso(rounded) }));
    showToast(`ISO ${rounded}`);
  };

  const handleSelectDialMode = useCallback(
    (nextDial: CameraDialMode) => {
      const prevDial = engineRef.current.dialMode;
      if (nextDial === prevDial) return;
      triggerHaptic('dial');
      if (engineRef.current.isRecording) stopVideoRecording();
      if (engineRef.current.computational.leActive) cancelLongExposure();
      if (panoStitcherRef.current.active) cancelPanorama();
      if (
        prevDial === 'timed_burst' &&
        tbStatusRef.current !== 'idle' &&
        tbStatusRef.current !== 'completed' &&
        tbStatusRef.current !== 'error'
      ) {
        if (tbStatusRef.current === 'countdown') {
          clearTimedBurstTimers();
          setTbStatus('idle');
        } else if (tbSessionRef.current) {
          pauseTimedBurstCapture();
          setTbStopDialogOpen(true);
          return;
        }
      }

      if (cinemaApplyTimerRef.current) {
        clearTimeout(cinemaApplyTimerRef.current);
        cinemaApplyTimerRef.current = null;
      }

      const wasCinema = prevDial === 'video' || prevDial === 'slomo' || prevDial === 'timelapse';
      const isCinema = nextDial === 'video' || nextDial === 'slomo' || nextDial === 'timelapse';

      engineRef.current.dialMode = nextDial;
      setDialMode(nextDial);

      if (isCinema) {
        setCaptureKind('video');
        const cinemaFps = engineRef.current.pro.cinemaVideo.fps;
        const cinemaAngle = engineRef.current.pro.cinemaVideo.shutterAngle;
        // Defer hardware track constraint update briefly so horizontal dial snap animation never hitches
        cinemaApplyTimerRef.current = setTimeout(() => {
          cinemaApplyTimerRef.current = null;
          void applyCinemaTrackConstraints(nextDial, cinemaFps, cinemaAngle);
        }, 60);
        showToast(
          nextDial === 'timelapse'
            ? `Time-Lapse Mode (${engineRef.current.pro.cinemaVideo.timelapseIntervalSec}s)`
            : nextDial === 'slomo'
            ? `Slo-Mo Mode (${engineRef.current.pro.cinemaVideo.slomoSpeed}×)`
            : `Pro Video (${cinemaFps}fps · ${cinemaAngle}°)`
        );
      } else {
        setCaptureKind('photo');
        // Restore 30fps or active EV only when transitioning out of Cinema or when custom exposure is active
        const hasCustomExposure =
          aeLockedRef.current ||
          Math.abs(cameraEvRef.current) >= 0.05 ||
          engineRef.current.pro.longExposure.duration !== 'auto';
        if (wasCinema && engineRef.current.inputType === 'webcam') {
          const cinemaAngle = engineRef.current.pro.cinemaVideo.shutterAngle;
          cinemaApplyTimerRef.current = setTimeout(() => {
            cinemaApplyTimerRef.current = null;
            void applyCinemaTrackConstraints(nextDial, 30, cinemaAngle);
          }, 60);
        } else if (
          hasCustomExposure &&
          engineRef.current.inputType === 'webcam' &&
          (getEffectiveEvRange(engineRef.current.exposureCaps).supported || aeLockedRef.current)
        ) {
          scheduleHardwareExposureApply(cameraEvRef.current, aeLockedRef.current);
        }

        if (nextDial === 'timed_burst') {
          const cfg = tbConfigRef.current;
          showToast(
            `Timed Burst (${cfg.intervalSec}s · ${cfg.unlimited ? 'Unlimited' : `${cfg.frameCount}f`} · ${cfg.playbackFps}fps)`
          );
        } else if (nextDial === 'motion_photo') {
          showToast('Motion Photo On');
        } else if (nextDial === 'pano') {
          showToast('Panorama Mode');
        } else {
          showToast('Photo Mode');
        }
      }
    },
    [
      applyCinemaTrackConstraints,
      cancelLongExposure,
      cancelPanorama,
      clearTimedBurstTimers,
      pauseTimedBurstCapture,
      scheduleHardwareExposureApply,
      showToast,
      stopVideoRecording,
    ]
  );

  const cycleFlashMode = useCallback(() => {
    setFlashMode((prev) => {
      const seq: FlashMode[] = ['off', 'auto', 'on'];
      const next = seq[(seq.indexOf(prev) + 1) % seq.length];
      showToast(`Flash: ${next.toUpperCase()}`);
      return next;
    });
  }, [showToast]);

  const selectFilmMode = useCallback(
    (id: string) => {
      setActivePresetId(null);
      const meta = FILTER_CATALOG.find((f) => f.id === id);
      setMode(meta ? id : 'original');
      if (meta) showToast(meta.label);
    },
    [showToast]
  );

  const applyCameraPreset = (preset: CameraPresetDefinition) => {

    const wbKey = preset.wbPreset || 'auto';
    const wb = WB_PRESETS[wbKey] || WB_PRESETS.auto;
    const defFx = createDefaultFxState();
    const defColor = createDefaultColorState();
    const targetIso = preset.isoGrain || 400;
    const isoGrainMap = computeGrainFromIso(targetIso);

    const validMode = FILTER_CATALOG.some((f) => f.id === preset.mode) ? preset.mode : 'original';
    setMode(validMode);
    setStyleId(preset.styleId || 'standard');
    setWbPreset(wbKey);
    setStudio((s) => ({ ...s, wbKelvin: wb.kelvin, wbTint: wb.tint }));
    setFlashMode(preset.flashMode || 'off');
    setHdrEnabled(Boolean(preset.hdrEnabled));
    setLight({ ...createDefaultLightState(), ...(preset.light || {}) });
    setColor({
      ...defColor,
      ...(preset.color || {}),
      hsl: preset.color?.hsl ? preset.color.hsl : defColor.hsl,
    });
    setDetail({ ...createDefaultDetailState(), ...(preset.detail || {}) });
    setFx({
      vignette: { ...defFx.vignette, ...(preset.fx?.vignette || {}) },
      grain: { ...isoGrainMap, ...(preset.fx?.grain || {}) },
      glow: { ...defFx.glow, ...(preset.fx?.glow || {}) },
      blur: { ...defFx.blur, ...(preset.fx?.blur || {}) },
      fade: { ...defFx.fade, ...(preset.fx?.fade || {}) },
      sharpen: { ...defFx.sharpen, ...(preset.fx?.sharpen || {}) },
      ca: { ...defFx.ca, ...(preset.fx?.ca || {}) },
      leaks: { ...defFx.leaks, ...(preset.fx?.leaks || {}) },
      halation: { ...defFx.halation, ...(preset.fx?.halation || {}) },
    });
    setPro((prev) => {
      const defPro = createDefaultProState();
      return {
        ...defPro,
        focusPoint: prev.focusPoint,
        zoom: prev.zoom,
        zoomShortcuts: prev.zoomShortcuts,
        gridThirds: prev.gridThirds,
        gridGolden: prev.gridGolden,
        grid4x4: prev.grid4x4,
        multiGrid: prev.multiGrid,
        timerSec: prev.timerSec,
        retinaFlashIntensity: prev.retinaFlashIntensity,
        cinemaVideo: prev.cinemaVideo,
        isoGrain: targetIso,
        dateStamp: { ...defPro.dateStamp, on: false },
        ...(preset.pro || {}),
      };
    });
    setActivePresetId(preset.id);
    showToast(`Preset: ${preset.name}`);
  };

  const createCustomPreset = (rawName: string, category: Exclude<CameraPresetCategory, 'all'>) => {
    const name = rawName.trim();
    if (!name) return;
    const filterMeta = FILTER_CATALOG.find((f) => f.id === mode);
    const words = name.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
    const badge =
      words.length >= 2
        ? `${words[0][0]}${words[1][0]}`.toUpperCase()
        : (words[0]?.slice(0, 4) || filterMeta?.code || 'USR').toUpperCase();
    const specs: string[] = [
      filterMeta?.label || mode,
      pro.aspectRatio !== 'native' ? pro.aspectRatio : `ISO ${Math.round(pro.isoGrain)}`,
    ];
    if (flashMode === 'on') specs.push('Flash On');

    const newPreset: CameraPresetDefinition = {
      id: `custom_${Date.now()}`,
      name,
      tagline: `Custom ${category} camera setup · ${filterMeta?.label || mode}`,
      badge,
      category,
      specs,
      isCustom: true,
      mode,
      styleId,
      wbPreset,
      flashMode,
      hdrEnabled,
      isoGrain: Math.round(pro.isoGrain),
      light: { ...light },
      color: {
        temperature: color.temperature,
        tint: color.tint,
        saturation: color.saturation,
        vibrance: color.vibrance,
        hsl: JSON.parse(JSON.stringify(color.hsl)),
      },
      detail: { ...detail },
      fx: JSON.parse(JSON.stringify(fx)),
      pro: {
        viewfinderStyle: pro.viewfinderStyle,
        retroShift: pro.retroShift,
        retroShiftIntensity: pro.retroShiftIntensity,
        focusMode: pro.focusMode,
        aspectRatio: pro.aspectRatio,
        fisheye: { ...pro.fisheye },
        portraitBlur: { ...pro.portraitBlur },
        bokeh: { ...pro.bokeh },
        miniature: { ...pro.miniature },
        tiltShift: { ...pro.tiltShift },
        focusStack: pro.focusStack,
        kaleidoscope: { ...pro.kaleidoscope },
        mirror: { ...pro.mirror },
        rgbSplit: { ...pro.rgbSplit },
        motionTrails: { ...pro.motionTrails },
        lightTrails: { ...pro.lightTrails },
        filmBurn: { ...pro.filmBurn },
        blackBars: { ...pro.blackBars },
        dateStamp: { ...pro.dateStamp },
        camcorderHud: { ...pro.camcorderHud },
      },
    };
    setCustomPresets((prev) => [newPreset, ...prev]);
    setActivePresetId(newPreset.id);
    showToast(`Saved preset "${name}"`);
  };

  const deleteCustomPreset = (id: string) => {
    setCustomPresets((prev) => prev.filter((p) => p.id !== id));
    if (activePresetId === id) setActivePresetId(null);
    showToast('Preset deleted');
  };

  const toggleUniqueEffect = (effectId: UniqueEffectId) => {
    const meta = UNIQUE_EFFECTS.find((u) => u.id === effectId);
    setPro((prev) => {
      const next = { ...prev };
      let enabledNow = false;

      switch (effectId) {
        case 'tilt_miniature': {
          enabledNow = !prev.miniature.on;
          const pos = Math.round((prev.miniature.orient === 'vertical' ? prev.focusPoint.x : prev.focusPoint.y) * 100);
          next.miniature = { ...prev.miniature, on: enabledNow, pos, width: 22, blur: 72, softness: 40 };
          if (enabledNow) {
            next.tiltShift = { ...prev.tiltShift, on: false };
            next.focusStack = false;
          }
          break;
        }
        case 'tilt_radial': {
          enabledNow = !prev.tiltShift.on;
          next.tiltShift = {
            ...prev.tiltShift,
            on: enabledNow,
            mode: 'radial',
            x: Math.round(prev.focusPoint.x * 100),
            y: Math.round(prev.focusPoint.y * 100),
            area: 26,
            trans: 42,
            blur: 68,
          };
          if (enabledNow) {
            next.miniature = { ...prev.miniature, on: false };
            next.focusStack = false;
          }
          break;
        }
        case 'focus_stack': {
          enabledNow = !prev.focusStack;
          next.focusStack = enabledNow;
          if (enabledNow) {
            next.focusMode = 'sharp';
            next.portraitBlur = { ...prev.portraitBlur, on: false };
            next.miniature = { ...prev.miniature, on: false };
            next.tiltShift = { ...prev.tiltShift, on: false };
            next.bokeh = { ...prev.bokeh, on: false };
          }
          break;
        }
        case 'motion_trails': {
          enabledNow = !prev.motionTrails.on;
          engineRef.current.computational.mtR = null;
          next.motionTrails = { ...prev.motionTrails, on: enabledNow, length: 82, intensity: 74 };
          break;
        }
        case 'light_trails': {
          enabledNow = !prev.lightTrails.on;
          engineRef.current.computational.ltR = null;
          next.lightTrails = { ...prev.lightTrails, on: enabledNow, length: 92, threshold: 155, brightness: 88 };
          break;
        }
        case 'prism_split': {
          enabledNow = !prev.rgbSplit.on;
          next.rgbSplit = { ...prev.rgbSplit, on: enabledNow, dist: 16, angle: 22, intensity: 85 };
          break;
        }
        case 'fisheye_lens': {
          enabledNow = !prev.fisheye.on;
          next.fisheye = { ...prev.fisheye, on: enabledNow, strength: 62, cx: 50, cy: 50 };
          break;
        }
        case 'star_bokeh': {
          enabledNow = !prev.bokeh.on;
          next.bokeh = { ...prev.bokeh, on: enabledNow, shape: 'starburst', intensity: 68, size: 18, softness: 45 };
          next.portraitBlur = { ...prev.portraitBlur, on: enabledNow, blur: 58, radius: 52 };
          if (enabledNow) next.focusStack = false;
          break;
        }
        case 'kaleidoscope_prism': {
          enabledNow = !prev.kaleidoscope.on;
          next.kaleidoscope = { ...prev.kaleidoscope, on: enabledNow, segments: 8, rotation: 0, cx: 50, cy: 50 };
          break;
        }
        case 'mirror_quad': {
          enabledNow = !prev.mirror.on;
          next.mirror = { ...prev.mirror, on: enabledNow, mode: 'four_way', x: 50, y: 50 };
          break;
        }
      }

      if (meta) {
        showToast(`${meta.name}: ${enabledNow ? 'On' : 'Off'}`);
      }
      return next;
    });
  };

  const clearUniqueEffects = () => {
    engineRef.current.computational.mtR = null;
    engineRef.current.computational.ltR = null;
    setPro((prev) => ({
      ...prev,
      focusStack: false,
      miniature: { ...prev.miniature, on: false },
      tiltShift: { ...prev.tiltShift, on: false },
      motionTrails: { ...prev.motionTrails, on: false },
      lightTrails: { ...prev.lightTrails, on: false },
      rgbSplit: { ...prev.rgbSplit, on: false },
      fisheye: { ...prev.fisheye, on: false },
      bokeh: { ...prev.bokeh, on: false },
      portraitBlur: { ...prev.portraitBlur, on: false },
      kaleidoscope: { ...prev.kaleidoscope, on: false },
      mirror: { ...prev.mirror, on: false },
    }));
    showToast('Unique effects cleared');
  };

  const resetCameraPreset = () => {
    setActivePresetId(null);
    setMode('original');
    setStyleId('standard');
    setWbPreset('auto');
    setStudio((s) => ({ ...s, wbKelvin: 5500, wbTint: 0 }));
    setFlashMode('off');
    setHdrEnabled(false);
    setLight(createDefaultLightState());
    setColor(createDefaultColorState());
    setDetail(createDefaultDetailState());
    setFx(createDefaultFxState());
    setPro((prev) => {
      const defPro = createDefaultProState();
      return {
        ...defPro,
        focusPoint: prev.focusPoint,
        zoom: prev.zoom,
        zoomShortcuts: prev.zoomShortcuts,
        gridThirds: prev.gridThirds,
        gridGolden: prev.gridGolden,
        grid4x4: prev.grid4x4,
        multiGrid: prev.multiGrid,
        timerSec: prev.timerSec,
        retinaFlashIntensity: prev.retinaFlashIntensity,
        cinemaVideo: prev.cinemaVideo,
      };
    });
    showToast('Camera reset to Default');
  };

  const toggleHdrMode = useCallback(() => {
    setHdrEnabled((v) => {
      const next = !v;
      showToast(next ? 'HDR On' : 'HDR Off');
      return next;
    });
  }, [showToast]);

  const cycleTimerMode = useCallback(() => {
    setPro((p) => {
      const seq = [0, 3, 5, 10];
      const next = seq[(seq.indexOf(p.timerSec) + 1) % seq.length];
      showToast(next === 0 ? 'Timer: Off' : `Timer: ${next}s`);
      return { ...p, timerSec: next };
    });
  }, [showToast]);

  const handleUploadClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleSavePng = useCallback(() => {
    if (engineRef.current.inputType === 'idle') {
      showToast('Allow camera access or import a photo first');
      return;
    }
    if (captureCanvasRef.current) {
      renderCleanExportFrame(captureCanvasRef.current);
      void downloadAsset(
        captureCanvasRef.current,
        `kamira-${engineRef.current.mode}-${Date.now()}.png`,
        buildCurrentExposureMeta()
      );
    }
  }, [buildCurrentExposureMeta, downloadAsset, renderCleanExportFrame, showToast]);

  const handleOpenGallery = useCallback(() => setGalleryOpen(true), []);
  const handleCloseGallery = useCallback(() => setGalleryOpen(false), []);
  const handleCloseFilters = useCallback(() => setFilterCarouselOpen(false), []);
  const handleOpenFilters = useCallback(() => {
    setActiveDrawer('none');
    setFilterCarouselOpen((v) => !v);
  }, []);
  const handleOpenTimedBurstSettings = useCallback(() => {
    setActiveDrawer('none');
    setFilterCarouselOpen(false);
    setTbSettingsOpen(true);
  }, []);
  const handleToggleOptics = useCallback(() => {
    setFilterCarouselOpen(false);
    setActiveDrawer((d) => (d === 'optics' ? 'none' : 'optics'));
  }, []);
  const handleToggleDarkroom = useCallback(() => {
    setFilterCarouselOpen(false);
    setDarkroomTab('filters');
    setDarkroomTabNonce((n) => n + 1);
    setActiveDrawer((d) => (d === 'darkroom' ? 'none' : 'darkroom'));
  }, []);
  const handleTogglePresets = useCallback(() => {
    setFilterCarouselOpen(false);
    setActiveDrawer((d) => (d === 'presets' ? 'none' : 'presets'));
  }, []);

  const stepFilmMode = useCallback(
    (delta: number) => {
      const idx = Math.max(0, FILTER_CATALOG.findIndex((f) => f.id === mode));
      const next = FILTER_CATALOG[(idx + delta + FILTER_CATALOG.length) % FILTER_CATALOG.length];
      selectFilmMode(next.id);
    },
    [mode, selectFilmMode]
  );

  const autoCalibrateSubject = () => {
    if (srcCanvasRef.current) {
      const pupils = detectPupils(srcCanvasRef.current);
      engineRef.current.eyes.lx = pupils.lx;
      engineRef.current.eyes.ly = pupils.ly;
      engineRef.current.eyes.rx = pupils.rx;
      engineRef.current.eyes.ry = pupils.ry;
      const fx = (pupils.lx + pupils.rx) * 0.5;
      const fy = (pupils.ly + pupils.ry) * 0.5;
      engineRef.current.focusCrop.sourceX = fx;
      engineRef.current.focusCrop.sourceY = fy;
      engineRef.current.focusCrop.anchorX = fx;
      engineRef.current.focusCrop.anchorY = fy;
      engineRef.current.focusCrop.effectiveFocus = { x: fx, y: fy };
      setPro((p) => ({
        ...p,
        focusPoint: { x: fx, y: fy },
        tiltShift: { ...p.tiltShift, x: Math.round(fx * 100), y: Math.round(fy * 100) },
      }));
      if (cameraActive && exposureCaps.exposureCompensationSupported) {
        scheduleHardwareExposureApply(cameraEvRef.current, aeLockedRef.current);
        showToast('Focus & AE calibrated');
      } else {
        showToast('Subject focus calibrated');
      }
    }
  };

  const revealFocusHud = () => {
    setFocusHudVisible(true);
    if (focusHudTimerRef.current) clearTimeout(focusHudTimerRef.current);
    focusHudTimerRef.current = setTimeout(() => setFocusHudVisible(false), 5500);
  };

  const activeBottomPanel = filterCarouselOpen ? 'filters' : activeDrawer;

  return (
    <div className="h-[100dvh] [@media(max-height:540px)]:h-auto [@media(max-height:540px)]:min-h-[100dvh] w-full overflow-hidden [@media(max-height:540px)]:overflow-y-auto flex flex-col bg-black text-white select-none">
      <OfflineIndicator />
      {/* Hidden File Upload Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) loadImageFile(f);
          e.target.value = '';
        }}
      />

      {/* TOP CLASSIC IPHONE 6 TOOLBAR */}
      <CameraTopBar
        facingMode={facingMode}
        isRecording={isRecording}
        recordingSeconds={recordingSeconds}
        showClock={captureKind === 'video' || isRecording}
        flashMode={flashMode}
        hdrEnabled={hdrEnabled}
        timerSec={pro.timerSec}
        autoFrameEnabled={autoFrameEnabled}
        subjectLocked={trackingHud.locked}
        debugOverlay={debugOverlay}
        onCycleFlash={cycleFlashMode}
        onToggleAutoFrame={toggleAutoFrameMode}
        onUnlockSubject={unlockTrackedSubject}
        onToggleDebug={toggleDebugOverlayMode}
        onToggleHdr={toggleHdrMode}
        onCycleTimer={cycleTimerMode}
        onUploadClick={handleUploadClick}
        onFlipCamera={flipCameraLens}
        onSavePng={handleSavePng}
      />

      {/* FULL-WIDTH UNOBSTRUCTED VIEWFINDER PREVIEW */}
      <main
        ref={stageRef}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) loadImageFile(f);
        }}
        onWheel={(e) => {
          if ((e.target as HTMLElement).closest('aside, [role="slider"]')) return;
          const factor = e.deltaY < 0 ? 1.08 : 1 / 1.08;
          const baseZoom = faceTrackRef.current.lock.active
            ? faceTrackRef.current.vcam.zoom
            : liveZoomRef.current;
          handleContinuousZoom(baseZoom * factor, false);
        }}
        className="relative flex-1 min-w-0 min-h-[240px] bg-black flex flex-col items-center justify-center px-1 sm:px-3 py-1 overflow-hidden"
      >
        {/* Blackmagic Camera–Inspired Cinema Telemetry & Scopes HUD (Video / Slo-Mo / Time-Lapse) */}
        {(dialMode === 'video' || dialMode === 'slomo' || dialMode === 'timelapse') && (
          <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/80 backdrop-blur-md border border-white/10 text-[10px] font-mono text-zinc-200 max-w-[calc(100%-16px)] overflow-x-auto no-scrollbar">
            {dialMode === 'video' && (
              <button
                type="button"
                onClick={() => {
                  const seq: (24 | 25 | 30 | 60)[] = [24, 25, 30, 60];
                  const nextFps = seq[(seq.indexOf(pro.cinemaVideo.fps) + 1) % seq.length];
                  setPro((p) => ({ ...p, cinemaVideo: { ...p.cinemaVideo, fps: nextFps } }));
                  void applyCinemaTrackConstraints('video', nextFps, pro.cinemaVideo.shutterAngle);
                }}
                className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white font-semibold cursor-pointer whitespace-nowrap"
                title="Cycle Frame Rate"
              >
                {pro.cinemaVideo.fps} FPS
              </button>
            )}
            {dialMode === 'slomo' && (
              <button
                type="button"
                onClick={() => {
                  const nextSpd: 0.5 | 0.25 = pro.cinemaVideo.slomoSpeed === 0.5 ? 0.25 : 0.5;
                  setPro((p) => ({ ...p, cinemaVideo: { ...p.cinemaVideo, slomoSpeed: nextSpd } }));
                }}
                className="px-1.5 py-0.5 rounded bg-[#facc15]/20 text-[#facc15] font-semibold cursor-pointer whitespace-nowrap"
                title="Toggle Slow Motion Playback Speed"
              >
                60FPS→{pro.cinemaVideo.slomoSpeed}×
              </button>
            )}
            {dialMode === 'timelapse' && (
              <button
                type="button"
                onClick={() => {
                  const seq: (0.5 | 1 | 2 | 5 | 10)[] = [0.5, 1, 2, 5, 10];
                  const nextInt = seq[(seq.indexOf(pro.cinemaVideo.timelapseIntervalSec) + 1) % seq.length];
                  setPro((p) => ({ ...p, cinemaVideo: { ...p.cinemaVideo, timelapseIntervalSec: nextInt } }));
                }}
                className="px-1.5 py-0.5 rounded bg-[#facc15]/20 text-[#facc15] font-semibold cursor-pointer whitespace-nowrap"
                title="Cycle Time-Lapse Capture Interval"
              >
                {isRecording ? `TL ${tlFramesCount}F` : `INT ${pro.cinemaVideo.timelapseIntervalSec}s`}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const seq: (90 | 180 | 270 | 360)[] = [90, 180, 270, 360];
                const nextAng = seq[(seq.indexOf(pro.cinemaVideo.shutterAngle) + 1) % seq.length];
                setPro((p) => ({ ...p, cinemaVideo: { ...p.cinemaVideo, shutterAngle: nextAng } }));
                void applyCinemaTrackConstraints(dialMode, pro.cinemaVideo.fps, nextAng);
              }}
              className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-zinc-200 cursor-pointer whitespace-nowrap"
              title="Cycle Cinema Shutter Angle"
            >
              {pro.cinemaVideo.shutterAngle}°
            </button>
            <span className="text-zinc-400 whitespace-nowrap">ISO {Math.round(pro.isoGrain)}</span>
            {pro.cinemaVideo.showHistogram && (
              <canvas
                ref={histCanvasRef}
                width={68}
                height={20}
                className="rounded-sm border border-white/15 shrink-0"
              />
            )}
            <button
              type="button"
              onClick={() =>
                setPro((p) => ({
                  ...p,
                  cinemaVideo: { ...p.cinemaVideo, showHistogram: !p.cinemaVideo.showHistogram },
                }))
              }
              className={`px-1.5 py-0.5 rounded cursor-pointer whitespace-nowrap ${
                pro.cinemaVideo.showHistogram ? 'bg-[#facc15]/20 text-[#facc15]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              HIST
            </button>
            <button
              type="button"
              onClick={() =>
                setPro((p) => ({
                  ...p,
                  cinemaVideo: { ...p.cinemaVideo, focusPeaking: !p.cinemaVideo.focusPeaking },
                }))
              }
              className={`px-1.5 py-0.5 rounded cursor-pointer whitespace-nowrap ${
                pro.cinemaVideo.focusPeaking ? 'bg-[#facc15]/20 text-[#facc15]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              PEAK
            </button>
            <button
              type="button"
              onClick={() =>
                setPro((p) => ({
                  ...p,
                  cinemaVideo: { ...p.cinemaVideo, zebras: !p.cinemaVideo.zebras },
                }))
              }
              className={`px-1.5 py-0.5 rounded cursor-pointer whitespace-nowrap ${
                pro.cinemaVideo.zebras ? 'bg-[#ef4444]/25 text-[#fca5a5]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              ZEBRA
            </button>
            {dialMode === 'video' && (
              <button
                type="button"
                onClick={() =>
                  setPro((p) => ({
                    ...p,
                    cinemaVideo: { ...p.cinemaVideo, recordAudio: !p.cinemaVideo.recordAudio },
                  }))
                }
                className={`px-1.5 py-0.5 rounded cursor-pointer whitespace-nowrap ${
                  pro.cinemaVideo.recordAudio ? 'bg-[#22c55e]/20 text-[#86efac]' : 'text-zinc-500 hover:text-white'
                }`}
              >
                MIC
              </button>
            )}
          </div>
        )}

        {/* Panorama Live Strip & Guidance Overlay */}
        {dialMode === 'pano' && (
          <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-black/80 backdrop-blur-md border border-white/10 text-[10px] font-mono text-zinc-200 max-w-[calc(100%-20px)]">
            {!panoActive ? (
              <span className="text-[#facc15] whitespace-nowrap">Tap Shutter · Pan steadily right →</span>
            ) : (
              <>
                <canvas
                  ref={panoPreviewCanvasRef}
                  width={128}
                  height={24}
                  className="rounded-sm border border-white/20 bg-zinc-950 shrink-0"
                />
                <span className="text-[#facc15] whitespace-nowrap">
                  {panoStatus.slices}f · {Math.round(panoStatus.pct)}%
                </span>
                <button
                  type="button"
                  onClick={capturePanoManualSlice}
                  className="px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer whitespace-nowrap"
                >
                  + Slice
                </button>
                <button
                  type="button"
                  onClick={finishPanorama}
                  className="px-2 py-0.5 rounded-full bg-[#facc15] text-black font-semibold cursor-pointer whitespace-nowrap"
                >
                  Done
                </button>
                <button
                  type="button"
                  onClick={cancelPanorama}
                  className="text-zinc-400 hover:text-white underline cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        )}

        {/* Subtle LIVE indicator strictly when Motion Photo mode is active */}
        {dialMode === 'motion_photo' && !pro.falseColor && (
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-black/65 backdrop-blur-sm text-[10px] font-semibold tracking-[0.12em] uppercase text-[#facc15] pointer-events-none">
            <span className="w-1.5 h-1.5 rounded-full bg-[#facc15] animate-pulse" />
            <span>LIVE</span>
          </div>
        )}

        {/* False Color IRE Legend (shown only when IRE meter is enabled in Optics) */}
        {pro.falseColor && (
          <div className="absolute top-11 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3 py-1 rounded-full bg-black/75 backdrop-blur-sm text-[10px] font-mono text-zinc-200 whitespace-nowrap overflow-x-auto max-w-[calc(100%-24px)]">
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#7c3aed]" />&lt;5%</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#06b6d4]" />25%</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#22c55e]" />50%</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#f472b6]" />66%</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#ef4444]" />&gt;94%</span>
          </div>
        )}

        {/* Long Exposure Progress Bar */}
        {leActive && (
          <div className="absolute top-10 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-black/85 border border-white/10 text-xs font-mono text-[#facc15] whitespace-nowrap">
            <span className="px-1.5 py-0.5 rounded bg-[#facc15]/15 text-[9px] font-semibold">
              {leProgress.badge}
            </span>
            <span>{leProgress.label}</span>
            {leProgress.frames > 0 && (
              <span className="text-[10px] text-zinc-300">{leProgress.frames}f</span>
            )}
            <div className="w-16 h-1 rounded-full bg-zinc-800 overflow-hidden">
              <div className="h-full bg-[#facc15]" style={{ width: `${leProgress.pct}%` }} />
            </div>
            {leProgress.isBulb && (
              <button
                type="button"
                onClick={finalizeLongExposure}
                className="px-2 py-0.5 rounded-full bg-[#facc15] text-black text-[10px] font-semibold cursor-pointer"
              >
                Finish
              </button>
            )}
            <button
              type="button"
              onClick={cancelLongExposure}
              className="text-[10px] text-zinc-300 underline cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Live Viewfinder Canvas (Unobstructed, Clean, Pinch-to-Zoom + Tap-to-Lock) */}
        <canvas
          ref={outCanvasRef}
          onTouchStart={(e) => {
            if (e.touches.length === 2) {
              const t0 = e.touches[0];
              const t1 = e.touches[1];
              const dist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
              const startZ = faceTrackRef.current.lock.active
                ? faceTrackRef.current.vcam.zoom
                : liveZoomRef.current;
              const fc = engineRef.current.focusCrop;
              fc.anchorX = fc.sourceX;
              fc.anchorY = fc.sourceY;
              pinchTouchRef.current = {
                active: true,
                startDist: dist,
                startZoom: startZ,
                lastZoom: startZ,
              };
              pinchSuppressClickUntilRef.current = performance.now() + 500;
              setPinchGestureActive(true);
            }
          }}
          onTouchMove={(e) => {
            if (pinchTouchRef.current.active && e.touches.length === 2) {
              const t0 = e.touches[0];
              const t1 = e.touches[1];
              const dist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
              const ratio = dist / Math.max(12, pinchTouchRef.current.startDist);
              const nextZoom = pinchTouchRef.current.startZoom * Math.pow(ratio, 1.05);
              pinchTouchRef.current.lastZoom = nextZoom;
              pinchSuppressClickUntilRef.current = performance.now() + 450;
              handleContinuousZoom(nextZoom, true);
            }
          }}
          onTouchEnd={(e) => {
            if (pinchTouchRef.current.active && e.touches.length < 2) {
              pinchTouchRef.current.active = false;
              pinchSuppressClickUntilRef.current = performance.now() + 350;
              setPinchGestureActive(false);
              handleContinuousZoom(pinchTouchRef.current.lastZoom, false);
            }
          }}
          onTouchCancel={() => {
            if (pinchTouchRef.current.active) {
              pinchTouchRef.current.active = false;
              pinchSuppressClickUntilRef.current = performance.now() + 350;
              setPinchGestureActive(false);
              handleContinuousZoom(pinchTouchRef.current.lastZoom, false);
            }
          }}
          onContextMenu={(e) => {
            if (faceTrackRef.current.lock.active) {
              e.preventDefault();
              unlockTrackedSubject();
            }
          }}
          onClick={(e) => {
            if (performance.now() < pinchSuppressClickUntilRef.current) return;
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            const nx = Math.max(0.01, Math.min(0.99, (e.clientX - rect.left) / rect.width));
            const ny = Math.max(0.01, Math.min(0.99, (e.clientY - rect.top) / rect.height));
            const fc = engineRef.current.focusCrop;
            const dispU = fc.lastMirrored ? 1 - nx : nx;
            const dispV = ny;
            const px = fc.lastCropX + dispU * fc.lastCropW;
            const py = fc.lastCropY + dispV * fc.lastCropH;

            const ft = faceTrackRef.current;
            if (engineRef.current.inputType === 'webcam' && ft.tracks.length > 0) {
              if (ft.lock.lockAt(ft.tracks, px, py)) {
                ft.lockEpoch += 1;
                ft.lastLockMissed = false;
                ft.pinch.reset();
                ft.hand = null;
                syncTrackingHudNow();
                showToast(`Locked on #${ft.lock.id}`);
              } else {
                showToast('No face there — tap a face or body');
              }
            }

            const srcU = Math.max(0.02, Math.min(0.98, (px - fc.lastBaseX) / Math.max(1, fc.lastBaseW)));
            const srcV = Math.max(0.02, Math.min(0.98, (py - fc.lastBaseY) / Math.max(1, fc.lastBaseH)));
            fc.sourceX = srcU;
            fc.sourceY = srcV;
            fc.effectiveFocus = { x: nx, y: ny };
            if (engineRef.current.pro.zoom <= 1.02) {
              fc.anchorX = srcU;
              fc.anchorY = srcV;
            }
            setPro((p) => ({
              ...p,
              focusPoint: { x: nx, y: ny },
              tiltShift: { ...p.tiltShift, x: Math.round(nx * 100), y: Math.round(ny * 100) },
              miniature: {
                ...p.miniature,
                pos: Math.round((p.miniature.orient === 'vertical' ? nx : ny) * 100),
              },
            }));
            revealFocusHud();
          }}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            engineRef.current.eyes.cursorX = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width - 0.5) * 2));
            engineRef.current.eyes.cursorY = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height - 0.5) * 2));
          }}
          onDoubleClick={() => {
            if (performance.now() < pinchSuppressClickUntilRef.current) return;
            void flipCameraLens();
          }}
          className="block bg-black cursor-crosshair touch-none"
        />

        {/* Camera Startup, Permission Error, Imported Photo Switchback & Model Status Overlays */}
        {cameraStatus === 'starting' && !camErrorMsg && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
            <div className="px-3.5 py-2 rounded-full bg-black/75 border border-white/10 text-[11px] font-mono text-zinc-300">
              Opening camera...
            </div>
          </div>
        )}

        {camErrorMsg && (cameraStatus === 'denied' || cameraStatus === 'unavailable' || cameraStatus === 'error') && (
          <div className="absolute inset-0 flex items-center justify-center px-4 z-20 pointer-events-none">
            <div className="pointer-events-auto max-w-[340px] w-full rounded-xl bg-zinc-950/92 backdrop-blur-md border border-white/15 p-4 flex flex-col items-center text-center gap-3">
              <p className="text-xs leading-relaxed text-zinc-200">{camErrorMsg}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {cameraStatus !== 'unavailable' && (
                  <button
                    type="button"
                    onClick={retryLiveCamera}
                    className="h-8 px-3 rounded-lg bg-[#facc15] text-black text-xs font-semibold cursor-pointer"
                  >
                    Retry Camera
                  </button>
                )}
                {cameraStatus === 'denied' && Boolean(getAndroidBridge()?.isNativeAndroid?.()) && (
                  <button
                    type="button"
                    onClick={() => getAndroidBridge()?.openAppSettings?.()}
                    className="h-8 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-medium cursor-pointer"
                  >
                    Open Settings
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-200 text-xs font-medium cursor-pointer"
                >
                  Import Photo
                </button>
              </div>
            </div>
          </div>
        )}

        {cameraStatus === 'photo' && (
          <button
            type="button"
            onClick={retryLiveCamera}
            className="mt-1.5 px-3 py-1 rounded-full bg-black/80 hover:bg-zinc-900 border border-[#facc15]/45 text-[#facc15] text-[11px] font-medium cursor-pointer z-20"
          >
            Return to Camera
          </button>
        )}

        {(modelStatus.error || (cameraActive && modelStatus.loading) || modelStatus.handWarning) && (
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-950/90 border border-white/15 text-[11px] font-mono text-zinc-200 max-w-[92vw] z-20">
            {modelStatus.loading && cameraActive && !modelStatus.error && (
              <span className="text-[#facc15]">Loading face &amp; hand tracking models...</span>
            )}
            {modelStatus.error && (
              <>
                <span className="text-[#fca5a5]">{modelStatus.error}</span>
                <button
                  type="button"
                  onClick={() => {
                    mpTrackersRef.current?.dispose();
                    mpTrackersRef.current = null;
                    void ensureModelsLoaded();
                  }}
                  className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white font-semibold cursor-pointer"
                >
                  Retry Models
                </button>
              </>
            )}
            {!modelStatus.error && modelStatus.handWarning && (
              <span className="text-[#fbbf24]">{modelStatus.handWarning}</span>
            )}
          </div>
        )}

        {/* Quick Hardware Exposure Compensation & AE-Lock Control */}
        {focusHudVisible && (() => {
          const evRange = getEffectiveEvRange(exposureCaps);
          const zeroPct =
            evRange.supported && evRange.max > evRange.min
              ? ((0 - evRange.min) / (evRange.max - evRange.min)) * 100
              : 50;
          return (
            <div
              onPointerDown={revealFocusHud}
              className="mt-1.5 flex flex-col gap-1.5 px-3 py-2 rounded-xl bg-black/82 backdrop-blur-md border border-white/12 z-10 w-[min(92vw,320px)]"
            >
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                <span className="text-[#facc15] font-semibold">
                  EV {evRange.supported ? formatEvValue(cameraEv) : aeLocked ? 'AE-L' : 'AUTO'}
                </span>
                <div className="flex items-center gap-1.5">
                  {(Math.abs(cameraEv) >= 0.05 ||
                    aeLocked ||
                    pro.longExposure.duration !== 'auto' ||
                    Math.abs(light.exposure) >= 0.05 ||
                    exposureStatus.hardwareMode === 'manual') && (
                    <button
                      type="button"
                      onClick={() => {
                        revealFocusHud();
                        handleResetCameraEv();
                      }}
                      className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-zinc-200 flex items-center gap-1 cursor-pointer"
                      title="Restore Normal Auto Exposure (0.0 EV)"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      <span>Auto</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!cameraActive || !exposureCaps.exposureLockSupported}
                    onClick={() => {
                      revealFocusHud();
                      handleToggleAeLock();
                    }}
                    className={`px-1.5 py-0.5 rounded flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      aeLocked ? 'bg-[#facc15] text-black font-semibold' : 'bg-white/10 hover:bg-white/20 text-zinc-200'
                    }`}
                    title={
                      exposureCaps.exposureLockSupported
                        ? aeLocked
                          ? 'Return to Auto Exposure'
                          : 'Lock Auto Exposure (AE-L)'
                        : 'Exposure Lock unsupported on this camera'
                    }
                  >
                    {aeLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                    <span>{aeLocked ? 'AE-L' : 'AE'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFocusHudVisible(false)}
                    className="px-1 text-zinc-400 hover:text-white cursor-pointer"
                    aria-label="Close Exposure Control"
                  >
                    ×
                  </button>
                </div>
              </div>

              {evRange.supported ? (
                <>
                  <div className="relative py-0.5">
                    <div
                      className="absolute top-1/2 -translate-y-1/2 w-[2px] h-3 bg-white/50 pointer-events-none rounded-full"
                      style={{ left: `${Math.max(2, Math.min(98, zeroPct))}%` }}
                      aria-hidden="true"
                    />
                    <input
                      type="range"
                      min={evRange.min}
                      max={evRange.max}
                      step={evRange.step}
                      value={Math.max(evRange.min, Math.min(evRange.max, cameraEv))}
                      onChange={(e) => {
                        revealFocusHud();
                        handleChangeCameraEv(parseFloat(e.target.value));
                      }}
                      className="analog-slider relative z-10 w-full"
                      aria-label="Quick Camera Exposure Compensation"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400 tabular-nums -mt-1">
                    <span>{evRange.min.toFixed(1)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        revealFocusHud();
                        handleResetCameraEv();
                      }}
                      className="text-zinc-200 hover:text-[#facc15] cursor-pointer"
                    >
                      0.0 EV
                    </button>
                    <span>+{evRange.max.toFixed(1)}</span>
                  </div>
                </>
              ) : (
                <div className="text-[10px] font-mono text-zinc-400">
                  {cameraActive
                    ? 'Camera/browser does not expose hardware EV compensation.'
                    : 'Camera feed inactive — hardware EV unavailable.'}
                </div>
              )}

              {exposureStatus.error && (
                <div className="text-[9px] font-mono text-[#fca5a5]">{exposureStatus.error}</div>
              )}
            </div>
          );
        })()}

        {/* Minimal Zoom, EV & Shutter Duration Selector Strip near bottom edge of preview */}
        <div ref={hudRef} className="mt-1.5 flex flex-col items-center gap-1 z-10 px-1 max-w-full">
          {shutterStripOpen && captureKind === 'photo' && dialMode !== 'pano' && (() => {
            const curOpt = findShutterOption(pro.longExposure.duration);
            const curPlan = resolveExposurePlan(curOpt, exposureCaps);
            return (
              <div className="flex flex-col items-center gap-1 max-w-full">
                <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-black/80 backdrop-blur-md border border-white/10 overflow-x-auto max-w-[calc(100vw-20px)] no-scrollbar">
                  {SHUTTER_SPEEDS.map((opt) => {
                    const active = pro.longExposure.duration === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void handleSelectShutterSpeed(opt.id)}
                        className={`h-6 px-2 rounded-full text-[10px] font-mono transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#facc15] text-black font-semibold'
                            : 'text-zinc-300 hover:text-white bg-white/5'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>
                <span className="text-[9px] font-mono text-zinc-400">
                  {curPlan.detailLabel} · {exposureCaps.photoCapabilitiesSummary}
                </span>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <ZoomControlBar
              zoom={
                trackingHud.locked && !pinchGestureActive
                  ? trackingHud.zoom
                  : liveZoom
              }
              minZoom={
                trackingHud.locked
                  ? 1.0
                  : hwZoomBounds.supported
                  ? Math.min(1.0, Math.max(0.5, hwZoomBounds.min))
                  : 1.0
              }
              maxZoom={
                trackingHud.locked
                  ? 3.5
                  : hwZoomBounds.supported
                  ? Math.max(8.0, hwZoomBounds.max)
                  : 8.0
              }
              shortcuts={pro.zoomShortcuts}
              hwZoomSupported={cameraActive && hwZoomSupported}
              isPinching={pinchGestureActive}
              subscribeZoom={subscribeLiveZoom}
              onZoomChange={handleContinuousZoom}
            />

            <button
              type="button"
              onClick={() => {
                if (focusHudVisible) {
                  setFocusHudVisible(false);
                } else {
                  revealFocusHud();
                }
              }}
              className={`h-7 px-2.5 rounded-full text-[10px] font-mono transition-colors cursor-pointer whitespace-nowrap backdrop-blur-sm tabular-nums ${
                Math.abs(cameraEv) >= 0.05 || aeLocked
                  ? 'bg-[#facc15]/20 text-[#facc15] border border-[#facc15]/40 font-semibold'
                  : focusHudVisible
                  ? 'bg-white/15 text-white'
                  : 'bg-black/55 text-zinc-300 hover:text-white'
              }`}
              title="Camera Exposure Compensation (EV) & AE Lock"
            >
              {cameraActive && exposureCaps.exposureCompensationSupported
                ? `${cameraEv > 0 ? '+' : ''}${cameraEv.toFixed(1)} EV${aeLocked ? ' · AE-L' : ''}`
                : aeLocked
                ? 'AE-L'
                : 'EV'}
            </button>

            {dialMode === 'timed_burst' && (
              <button
                type="button"
                onClick={() => setTbSettingsOpen(true)}
                className="h-7 px-2.5 rounded-full text-[10px] font-mono transition-colors cursor-pointer whitespace-nowrap backdrop-blur-sm bg-[#facc15]/15 text-[#facc15] border border-[#facc15]/40 font-semibold flex items-center gap-1"
                title="Configure Timed Burst Settings"
              >
                <Settings className="w-3 h-3" />
                <span>
                  {tbConfig.intervalSec}s · {tbConfig.unlimited ? '∞' : `${tbConfig.frameCount}f`} ·{' '}
                  {tbConfig.playbackFps}fps
                </span>
              </button>
            )}

            {captureKind === 'photo' && dialMode !== 'pano' && (
              <button
                type="button"
                onClick={() => setShutterStripOpen((v) => !v)}
                className={`h-7 px-2.5 rounded-full text-[10px] font-mono transition-colors cursor-pointer whitespace-nowrap backdrop-blur-sm ${
                  pro.longExposure.duration !== 'auto'
                    ? 'bg-[#facc15]/20 text-[#facc15] border border-[#facc15]/40 font-semibold'
                    : shutterStripOpen
                    ? 'bg-white/15 text-white'
                    : 'bg-black/55 text-zinc-300 hover:text-white'
                }`}
                title="Shutter Speed / Long Exposure"
              >
                {findShutterOption(pro.longExposure.duration).shortLabel}
              </button>
            )}
          </div>
        </div>

        {/* Timed Burst Live HUD */}
        <TimedBurstLiveHud
          status={tbStatus}
          countdownSeconds={tbCountdown}
          capturedCount={tbCapturedCount}
          targetFrames={tbTargetFrames}
          nextFrameInSec={tbNextFrameInSec}
          elapsedSec={tbElapsedSec}
          onCancelCountdown={() => {
            clearTimedBurstTimers();
            if (tbSessionRef.current) {
              void deleteSessionFramesAndSession(tbSessionRef.current.id).catch(() => {});
              tbSessionRef.current = null;
            }
            setTbStatus('idle');
          }}
          onPause={pauseTimedBurstCapture}
          onResume={resumeTimedBurstCapture}
          onRequestStop={() => {
            pauseTimedBurstCapture();
            setTbStopDialogOpen(true);
          }}
        />

        {/* Drag-and-Drop Overlay */}
        {dragOver && (
          <div className="absolute inset-4 rounded-2xl border border-dashed border-[#facc15] bg-black/85 backdrop-blur-md flex flex-col items-center justify-center gap-1.5 z-40 pointer-events-none">
            <div className="text-sm font-semibold text-white">Drop Photo into Viewfinder</div>
            <div className="text-xs font-mono text-[#facc15]">PNG, JPG, WEBP</div>
          </div>
        )}

        {/* Countdown Overlay */}
        {countdownVal !== null && (
          <div className="absolute inset-0 bg-black/60 backdrop-blur-xs flex flex-col items-center justify-center gap-3 z-40">
            <div className="text-7xl font-semibold font-mono text-white">{countdownVal}</div>
            <button
              type="button"
              onClick={() => {
                if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
                countdownTimerRef.current = null;
                setCountdownVal(null);
              }}
              className="h-9 px-4 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Smooth Viewfinder Frame Flash & Optical Shutter Animation (Photo, Burst, Video Start/Stop) */}
        {captureFlash && (
          <>
            <div
              key={`vf-${captureFlash.nonce}`}
              className={`absolute inset-0 pointer-events-none z-[25] border-2 rounded-lg ${
                captureFlash.variant === 'video-start'
                  ? 'border-[#ef4444]/85 capture-flash-video-start capture-flash-bg-video-start'
                  : captureFlash.variant === 'video-stop'
                  ? 'border-[#facc15]/70 capture-flash-video-stop capture-flash-bg-video-stop'
                  : captureFlash.variant === 'burst'
                  ? 'border-white/55 capture-flash-burst capture-flash-bg-burst'
                  : 'border-white/80 capture-flash-photo capture-flash-bg-photo'
              }`}
              aria-hidden="true"
            />
            {captureFlash.variant === 'photo' && (
              <div
                key={`curtain-${captureFlash.nonce}`}
                className="fixed inset-0 bg-black pointer-events-none z-[68] capture-flash-curtain"
                aria-hidden="true"
              />
            )}
            <div
              key={`screen-${captureFlash.nonce}`}
              className={`fixed inset-0 pointer-events-none z-[70] ${
                captureFlash.variant === 'video-start'
                  ? 'capture-flash-video-start capture-flash-screen-video-start'
                  : captureFlash.variant === 'video-stop'
                  ? 'capture-flash-video-stop capture-flash-screen-video-stop'
                  : captureFlash.variant === 'burst'
                  ? 'capture-flash-burst capture-flash-screen-burst'
                  : 'capture-flash-photo capture-flash-screen-photo'
              }`}
              aria-hidden="true"
            />
          </>
        )}

        {/* Front-Facing Warm-Toned Retina Screen Flash */}
        <div
          className="fixed inset-0 pointer-events-none z-[70] transition-opacity duration-200 ease-out"
          style={{
            opacity: retinaFlashActive ? 0.22 + (pro.retinaFlashIntensity / 100) * 0.78 : 0,
            background: 'radial-gradient(circle at center, #fffaf0 0%, #fff1d8 55%, #ffe2b8 100%)',
          }}
          aria-hidden="true"
        />

        {/* Minimal Transient Toast */}
        {toastMsg && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-black/75 backdrop-blur-md text-[11px] font-medium text-white whitespace-nowrap pointer-events-none">
            {toastMsg}
          </div>
        )}

        {/* Secondary Panels: DARKROOM & OPTICS */}
        <DarkroomDrawer
          open={activeDrawer === 'darkroom'}
          initialTab={darkroomTab}
          tabNonce={darkroomTabNonce}
          mode={mode}
          styleId={styleId}
          wbPreset={wbPreset}
          isoGrain={pro.isoGrain}
          retroShift={pro.retroShift}
          retroShiftIntensity={pro.retroShiftIntensity}
          light={light}
          color={color}
          detail={detail}
          fx={fx}
          studio={studio}
          onClose={() => setActiveDrawer('none')}
          onResetAll={() => {
            setLight(createDefaultLightState());
            setColor(createDefaultColorState());
            setDetail(createDefaultDetailState());
            setFx(createDefaultFxState());
            showToast('Darkroom reset');
          }}
          onSelectMode={selectFilmMode}
          onStepMode={stepFilmMode}
          onSelectStyle={(s) => setStyleId(s)}
          onSelectWb={(wb) => {
            setWbPreset(wb);
            const p = WB_PRESETS[wb];
            if (p) setStudio((s) => ({ ...s, wbKelvin: p.kelvin, wbTint: p.tint }));
          }}
          onChangeIso={handleChangeIso}
          onChangeRetroShift={(rs: RetroShiftProfile) => {
            setPro((p) => ({ ...p, retroShift: rs }));
            showToast(rs === 'off' ? 'Retro-Shift Off' : `Retro-Shift: ${rs.replace('_', ' ')}`);
          }}
          onChangeRetroShiftIntensity={(val) => setPro((p) => ({ ...p, retroShiftIntensity: val }))}
          onUpdateLight={(patch) => setLight((l) => ({ ...l, ...patch }))}
          onUpdateColor={(patch) => setColor((c) => ({ ...c, ...patch }))}
          onUpdateHsl={(band, patch) =>
            setColor((c) => ({
              ...c,
              hsl: { ...c.hsl, [band]: { ...c.hsl[band], ...patch } },
            }))
          }
          onUpdateDetail={(patch) => setDetail((d) => ({ ...d, ...patch }))}
          onUpdateFx={(key, patch) => setFx((f) => ({ ...f, [key]: { ...f[key], ...patch } }))}
          onUpdateStudio={(patch) => setStudio((s) => ({ ...s, ...patch }))}
        />

        <OpticsDrawer
          open={activeDrawer === 'optics'}
          pro={pro}
          cameraActive={cameraActive}
          cameraEv={cameraEv}
          aeLocked={aeLocked}
          exposureStatus={exposureStatus}
          flashMode={flashMode}
          hdrEnabled={hdrEnabled}
          leActive={leActive}
          exposureCaps={exposureCaps}
          onClose={() => setActiveDrawer('none')}
          onResetPro={() => {
            engineRef.current.focusCrop.sourceX = 0.5;
            engineRef.current.focusCrop.sourceY = 0.44;
            engineRef.current.focusCrop.anchorX = 0.5;
            engineRef.current.focusCrop.anchorY = 0.44;
            engineRef.current.focusCrop.effectiveFocus = { x: 0.5, y: 0.44 };
            setPro(createDefaultProState());
            handleResetCameraEv();
            void setZoomLevel(1.0);
            showToast('Optics & exposure reset');
          }}
          onUpdatePro={(updater) => setPro(updater)}
          onChangeCameraEv={handleChangeCameraEv}
          onResetCameraEv={handleResetCameraEv}
          onToggleAeLock={handleToggleAeLock}
          onChangeIso={handleChangeIso}
          onSetZoom={setZoomLevel}
          onSelectShutterSpeed={handleSelectShutterSpeed}
          onStartLongExp={() => startLongExposure()}
          onCancelLongExp={cancelLongExposure}
          onClearLightTrails={() => {
            engineRef.current.computational.ltR = null;
            showToast('Light trails cleared');
          }}
          onAutoCalibrate={autoCalibrateSubject}
          onCycleFlash={cycleFlashMode}
          onToggleHdr={toggleHdrMode}
          onChangeCinemaFpsAndAngle={(fps, ang) => void applyCinemaTrackConstraints(dialMode, fps, ang)}
        />

        <PresetsDrawer
          open={activeDrawer === 'presets'}
          presets={[...customPresets, ...CAMERA_PRESETS]}
          activePresetId={activePresetId}
          pro={pro}
          onClose={() => setActiveDrawer('none')}
          onSelectPreset={applyCameraPreset}
          onCreatePreset={createCustomPreset}
          onDeletePreset={deleteCustomPreset}
          onResetPreset={resetCameraPreset}
          onToggleUniqueEffect={toggleUniqueEffect}
          onUpdateMiniatureOrient={(orient) =>
            setPro((p) => ({
              ...p,
              miniature: {
                ...p.miniature,
                orient,
                pos: Math.round((orient === 'vertical' ? p.focusPoint.x : p.focusPoint.y) * 100),
              },
            }))
          }
          onClearUniqueEffects={clearUniqueEffects}
        />
      </main>

      {/* STATIC LIGHTWEIGHT HORIZONTAL FILTER CAROUSEL */}
      <FilterCarousel
        open={filterCarouselOpen}
        mode={mode}
        onSelectMode={selectFilmMode}
        onClose={handleCloseFilters}
      />

      {/* BOTTOM CLASSIC IPHONE 6 SHUTTER, CENTERED MODE DIAL & ENTRY LINKS */}
      <BottomShutterBar
        dialMode={dialMode}
        captureKind={captureKind}
        isRecording={isRecording}
        leActive={leActive}
        leIsBulb={leProgress.isBulb}
        panoActive={panoActive}
        timedBurstActive={
          tbStatus === 'capturing' ||
          tbStatus === 'saving' ||
          tbStatus === 'preparing' ||
          tbStatus === 'paused' ||
          tbStatus === 'countdown'
        }
        activeShutterLabel={
          pro.longExposure.duration !== 'auto'
            ? findShutterOption(pro.longExposure.duration).shortLabel
            : undefined
        }
        captureFlashNonce={captureFlash?.nonce ?? 0}
        captureFlashVariant={captureFlash?.variant ?? 'photo'}
        captures={captures}
        activePanel={activeBottomPanel}
        onSelectDialMode={handleSelectDialMode}
        onShutterAction={handleShutterAction}
        onOpenGallery={handleOpenGallery}
        onOpenFilters={handleOpenFilters}
        onOpenTimedBurstSettings={handleOpenTimedBurstSettings}
        onToggleOptics={handleToggleOptics}
        onToggleDarkroom={handleToggleDarkroom}
        onTogglePresets={handleTogglePresets}
      />

      {/* CONTACT SHEET GALLERY */}
      <GalleryModal
        open={galleryOpen}
        captures={captures}
        onClose={handleCloseGallery}
        onDownloadAsset={downloadAsset}
        onExportMotionStrip={async (item) => {
          const cap = captureCanvasRef.current;
          if (!cap || item.frames.length <= 1) return;
          const count = Math.min(6, item.frames.length);
          const step = Math.max(1, Math.floor(item.frames.length / count));
          const imgs = await Promise.all(
            Array.from({ length: count }, (_, idx) => {
              return new Promise<HTMLImageElement | null>((res) => {
                const im = new Image();
                im.onload = () => res(im);
                im.onerror = () => res(null);
                im.src = item.frames[Math.min(item.frames.length - 1, idx * step)];
              });
            })
          );
          const validImgs = imgs.filter((im): im is HTMLImageElement => Boolean(im && im.width > 0 && im.height > 0));
          if (validImgs.length === 0) return;
          const fw = validImgs[0].width;
          const fh = validImgs[0].height;
          cap.width = fw * validImgs.length;
          cap.height = fh;
          const cctx = cap.getContext('2d', { alpha: false });
          if (cctx) {
            validImgs.forEach((im, i) => cctx.drawImage(im, i * fw, 0, fw, fh));
            downloadAsset(cap, `kamira-contact-strip-${Date.now()}.png`);
          }
        }}
      />

      {/* TIMED BURST SETTINGS & WORKFLOW MODALS */}
      <TimedBurstSettingsSheet
        open={tbSettingsOpen}
        config={tbConfig}
        disabled={tbStatus === 'capturing' || tbStatus === 'saving' || tbStatus === 'generating'}
        wakeLockSupported={typeof navigator !== 'undefined' && 'wakeLock' in navigator}
        outputResolutionLabel={`${outCanvasRef.current?.width || 640}×${outCanvasRef.current?.height || 800}`}
        onChangeConfig={(next) => {
          setTbConfig(next);
          saveTimedBurstConfig(next);
        }}
        onClose={() => setTbSettingsOpen(false)}
      />

      <TimedBurstStopDialog
        open={tbStopDialogOpen}
        capturedCount={tbCapturedCount}
        onGenerateVideo={() => {
          if (tbSessionRef.current) {
            void generateTimedBurstVideo(tbSessionRef.current);
          }
        }}
        onResume={resumeTimedBurstCapture}
        onDiscard={() => void discardTimedBurstSession(tbSessionRef.current)}
      />

      <TimedBurstRecoveryDialog
        session={tbRecoverSession}
        onResumeCapture={() => {
          const s = tbRecoverSession;
          setTbRecoverSession(null);
          if (s) {
            setDialMode('timed_burst');
            setCaptureKind('photo');
            void startTimedBurstCapture(s);
          }
        }}
        onGenerateVideo={() => {
          const s = tbRecoverSession;
          setTbRecoverSession(null);
          if (s) void generateTimedBurstVideo(s);
        }}
        onDiscard={() => void discardTimedBurstSession(tbRecoverSession)}
      />

      <TimedBurstGeneratingModal
        open={tbGeneratingOpen}
        progress={tbEncodeProgress}
        errorMsg={tbEncodeError}
        onCancel={() => {
          tbAbortEncodeRef.current = true;
        }}
        onRetry={() => {
          if (tbEncodeSessionRef.current) {
            void generateTimedBurstVideo(tbEncodeSessionRef.current);
          }
        }}
        onDiscard={() => void discardTimedBurstSession(tbEncodeSessionRef.current)}
      />

      <TimedBurstCompleteModal
        open={tbStatus === 'completed' && tbCompletedVideo !== null && tbCompletedUrl !== null}
        video={tbCompletedVideo}
        videoUrl={tbCompletedUrl}
        onOpenInGallery={() => {
          setTbStatus('idle');
          setTbCompletedVideo(null);
          setTbCompletedUrl(null);
          setGalleryOpen(true);
        }}
        onShare={async (vid) => {
          try {
            const file = new File([vid.blob], vid.filename, { type: vid.mimeType });
            if (navigator.share && navigator.canShare?.({ files: [file] })) {
              await navigator.share({ title: 'Kamira Timed Burst', files: [file] });
              return;
            }
          } catch {
            // fallback to download
          }
          if (tbCompletedUrl) {
            void downloadAsset(tbCompletedUrl, vid.filename);
          }
        }}
        onDelete={async (vid) => {
          await deletePersistedTimedBurstVideo(vid.id).catch(() => {});
          setCaptures((prev) => prev.filter((c) => c.timedBurstMeta?.persistedVideoId !== vid.id));
          setTbStatus('idle');
          setTbCompletedVideo(null);
          setTbCompletedUrl(null);
          showToast('Timed Burst video deleted');
        }}
        onStartNew={() => {
          setTbStatus('idle');
          setTbCompletedVideo(null);
          setTbCompletedUrl(null);
        }}
      />
    </div>
  );
}
