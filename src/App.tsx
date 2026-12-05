/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ASPECT_RATIOS,
  CAMERA_PRESETS,
  CameraPresetCategory,
  CameraPresetDefinition,
  CaptureItem,
  ColorState,
  computeGrainFromIso,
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
  WB_PRESETS,
} from './types/camera';
import {
  applyPhotographicStyle,
  applyRetroShiftPixelPass,
  applyStudioGradingAndDetail,
} from './engine/colorAndGrading';
import {
  applyCinemaProPreEffects,
  applyPostOverlaysAndCinemaFx,
  ComputationalBuffers,
  renderAnalogViewfinderAndGuides,
  renderAsciiAndBrailleModes,
  renderVisualModes,
} from './engine/filtersAndViewfinder';
import { detectPupils, generateDemoPortrait } from './engine/demoPortrait';
import { CameraTopBar, FlashMode } from './components/CameraTopBar';
import { BottomShutterBar, CameraDialMode } from './components/BottomShutterBar';
import { DarkroomDrawer, DarkroomTab } from './components/DarkroomDrawer';
import { OpticsDrawer } from './components/OpticsDrawer';
import { PresetsDrawer } from './components/PresetsDrawer';
import { FilterCarousel } from './components/FilterCarousel';
import { GalleryModal } from './components/GalleryModal';

const STORAGE_KEY = 'ascii_cam_vintage_v5';
const CUSTOM_PRESETS_KEY = 'ascii_cam_custom_presets_v1';
const MATRIX_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ#$%*+=-';

export default function App() {
  // Primary React UI state (synced to mutable engine ref for 60fps lock-free loop)
  const [mode, setMode] = useState<string>('super8');
  const [styleId, setStyleId] = useState<string>('standard');
  const [wbPreset, setWbPreset] = useState<string>('auto');
  const [isLiveCam, setIsLiveCam] = useState<boolean>(false);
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
    shutter: 100,
    wbKelvin: 5500,
    wbTint: 0,
    density: 124,
    contrast: 1.25,
    noiseGate: 0.06,
    gazeRange: 1.0,
    blinkRate: 1.0,
    autoGlance: true,
    followCursor: false,
    alignEyes: false,
    tickAudio: false,
    matrixMode: 'auto' as 'auto' | 'on' | 'off',
  });

  const [activeDrawer, setActiveDrawer] = useState<'none' | 'darkroom' | 'optics' | 'presets'>('none');
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [customPresets, setCustomPresets] = useState<CameraPresetDefinition[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_PRESETS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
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
  const [flashActive, setFlashActive] = useState<boolean>(false);
  const [retinaFlashActive, setRetinaFlashActive] = useState<boolean>(false);
  const [countdownVal, setCountdownVal] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<boolean>(false);
  const [leActive, setLeActive] = useState<boolean>(false);
  const [leProgress, setLeProgress] = useState<{ pct: number; label: string }>({ pct: 0, label: '0.0s' });
  const [hwZoomSupported, setHwZoomSupported] = useState<boolean>(false);
  const [hwTorchSupported, setHwTorchSupported] = useState<boolean>(false);

  // Refs for DOM & offscreen rendering buffers
  const stageRef = useRef<HTMLDivElement | null>(null);
  const hudRef = useRef<HTMLDivElement | null>(null);
  const outCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const srcCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const effCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workImgRef = useRef<ImageData | null>(null);
  const webcamVideoRef = useRef<HTMLVideoElement | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const capturingFlashRef = useRef<boolean>(false);
  const autoShutterDragFlashRef = useRef<boolean>(false);

  // Mutable 60fps engine state mirror
  const engineRef = useRef({
    inputType: 'demo' as 'demo' | 'image' | 'webcam',
    facingMode: 'user' as 'user' | 'environment',
    hardwareZoom: { supported: false, min: 1, max: 1, step: 0.1 },
    hardwareTorch: { supported: false },
    mode: 'super8',
    style: 'standard',
    light: createDefaultLightState(),
    color: createDefaultColorState(),
    detail: createDefaultDetailState(),
    fx: createDefaultFxState(),
    pro: createDefaultProState(),
    studio: {
      shutter: 100,
      wbKelvin: 5500,
      wbTint: 0,
      density: 124,
      contrast: 1.25,
      noiseGate: 0.06,
      gazeRange: 1.0,
      blinkRate: 1.0,
      autoGlance: true,
      followCursor: false,
      alignEyes: false,
      tickAudio: false,
      matrixMode: 'auto' as 'auto' | 'on' | 'off',
    },
    isRecording: false,
    dialMode: 'photo' as CameraDialMode,
    flashMode: 'off' as FlashMode,
    hdrEnabled: false,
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
    persist: {
      bufR: null as Float32Array | null,
      bufG: null as Float32Array | null,
      bufB: null as Float32Array | null,
      lastSampleTime: 0,
      strobeGain: 1.0,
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
      leAccR: null,
      leAccG: null,
      leAccB: null,
      ltR: null,
      ltG: null,
      ltB: null,
      sdR: null,
      sdG: null,
      sdB: null,
      sdPrevLum: null,
    } as ComputationalBuffers,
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
    lastHushStep: -1,
    audioCtx: null as AudioContext | null,
  });

  // Keep engineRef synchronized with React state
  useEffect(() => {
    engineRef.current.mode = mode;
    engineRef.current.style = styleId;
    engineRef.current.light = light;
    engineRef.current.color = color;
    engineRef.current.detail = detail;
    engineRef.current.fx = fx;
    engineRef.current.pro = pro;
    engineRef.current.studio = studio;
    engineRef.current.isRecording = isRecording;
    engineRef.current.dialMode = dialMode;
    engineRef.current.facingMode = facingMode;
    engineRef.current.flashMode = flashMode;
    engineRef.current.hdrEnabled = hdrEnabled;
  }, [mode, styleId, light, color, detail, fx, pro, studio, isRecording, dialMode, facingMode, flashMode, hdrEnabled]);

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

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 2300);
  }, []);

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
    if (activeMode === 'vhs_wide' || activeMode === 'camcorder_rec') return 16 / 9;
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

    out.style.width = `${cssW}px`;
    out.style.height = `${cssH}px`;
    if (out.width !== bufW || out.height !== bufH) {
      out.width = bufW;
      out.height = bufH;
    }
  }, [getSourceDims, getTargetAspect]);

  useEffect(() => {
    syncCanvasDimensions();
  }, [pro.aspectRatio, mode, isLiveCam, activeDrawer, filterCarouselOpen, syncCanvasDimensions]);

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

  const stopLiveWebcam = useCallback((silent = false) => {
    if (webcamStreamRef.current) {
      void setTrackTorch(false);
      webcamStreamRef.current.getTracks().forEach((t) => t.stop());
      webcamStreamRef.current = null;
    }
    if (webcamVideoRef.current) {
      webcamVideoRef.current.srcObject = null;
    }
    engineRef.current.hardwareZoom = { supported: false, min: 1, max: 1, step: 0.1 };
    engineRef.current.hardwareTorch = { supported: false };
    setHwZoomSupported(false);
    setHwTorchSupported(false);
    if (engineRef.current.inputType === 'webcam') {
      engineRef.current.inputType = 'image';
      setIsLiveCam(false);
      syncCanvasDimensions();
      if (!silent) showToast('Live Cam stopped');
    }
  }, [setTrackTorch, showToast, syncCanvasDimensions]);

  const startLiveWebcam = useCallback(
    async (overrideFacing?: 'user' | 'environment') => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          showToast('Camera API unavailable in this browser');
          return;
        }
        stopLiveWebcam(true);
        const targetFacing = overrideFacing || engineRef.current.facingMode;
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: targetFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        webcamStreamRef.current = stream;
        const vid = webcamVideoRef.current;
        if (vid) {
          vid.srcObject = stream;
          await vid.play();
        }
        const track = stream.getVideoTracks()[0];
        if (track?.getCapabilities) {
          const caps = track.getCapabilities() as MediaTrackCapabilities & {
            zoom?: { min: number; max: number; step: number };
            torch?: boolean;
          };
          if (caps.zoom && caps.zoom.max > caps.zoom.min) {
            engineRef.current.hardwareZoom = {
              supported: true,
              min: caps.zoom.min || 1,
              max: caps.zoom.max || 1,
              step: caps.zoom.step || 0.1,
            };
            setHwZoomSupported(true);
          }
          if (caps.torch) {
            engineRef.current.hardwareTorch = { supported: true };
            setHwTorchSupported(true);
          }
        }
        engineRef.current.inputType = 'webcam';
        engineRef.current.persist.bufR = null;
        engineRef.current.motionRing = [];
        setIsLiveCam(true);
        syncCanvasDimensions();
        showToast(`Live Cam active (${targetFacing === 'user' ? 'Front' : 'Rear'})`);
      } catch {
        showToast('Camera permission denied — using studio portrait');
        setIsLiveCam(false);
      }
    },
    [showToast, stopLiveWebcam, syncCanvasDimensions]
  );

  const flipCameraLens = useCallback(async () => {
    const next: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(next);
    engineRef.current.facingMode = next;
    engineRef.current.focusCrop.sourceX = 0.5;
    engineRef.current.focusCrop.sourceY = 0.44;
    engineRef.current.focusCrop.anchorX = 0.5;
    engineRef.current.focusCrop.anchorY = 0.44;
    engineRef.current.focusCrop.effectiveFocus = { x: 0.5, y: 0.44 };
    setPro((p) => ({ ...p, focusPoint: { x: 0.5, y: 0.44 } }));
    if (engineRef.current.inputType === 'webcam') {
      await startLiveWebcam(next);
    } else {
      showToast(`Next lens: ${next === 'user' ? 'Front' : 'Rear'}`);
    }
  }, [facingMode, showToast, startLiveWebcam]);

  const setZoomLevel = useCallback(async (newZoom: number) => {
    const z = Math.max(1.0, Math.min(8.0, Number(newZoom) || 1.0));
    const fc = engineRef.current.focusCrop;
    fc.anchorX = fc.sourceX;
    fc.anchorY = fc.sourceY;
    const isCenteredAnchor = Math.hypot(fc.anchorX - 0.5, fc.anchorY - 0.5) < 0.06;

    setPro((p) => ({ ...p, zoom: z }));
    if (engineRef.current.inputType === 'webcam' && webcamStreamRef.current && engineRef.current.hardwareZoom.supported) {
      try {
        const track = webcamStreamRef.current.getVideoTracks()[0];
        const hwTarget = isCenteredAnchor
          ? Math.max(engineRef.current.hardwareZoom.min, Math.min(engineRef.current.hardwareZoom.max, z))
          : engineRef.current.hardwareZoom.min;
        await track.applyConstraints({ advanced: [{ zoom: hwTarget } as MediaTrackConstraintSet] });
      } catch {
        // fallback to digital zoom
      }
    }
  }, []);

  const renderCleanExportFrame = useCallback(
    (targetCanvas: HTMLCanvasElement, flashFill = false, warmToneFlash = false) => {
      const out = outCanvasRef.current;
      const work = workCanvasRef.current;
      const fxC = fxCanvasRef.current;
      const effC = effCanvasRef.current;
      if (!out || !work || !fxC || !effC) return;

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
        const fxCenter = eng.mode === 'shutter_drag' ? effFocus.x : 0.5;
        const fyCenter = eng.mode === 'shutter_drag' ? effFocus.y : 0.45;
        const grad = ctx.createRadialGradient(
          w * fxCenter,
          h * fyCenter,
          w * 0.04,
          w * fxCenter,
          h * fyCenter,
          Math.max(w, h) * (eng.mode === 'shutter_drag' ? 0.58 : 0.72)
        );
        if (warmToneFlash) {
          grad.addColorStop(0, 'rgba(255, 242, 214, 0.30)');
          grad.addColorStop(1, 'rgba(255, 228, 186, 0.05)');
        } else {
          grad.addColorStop(0, eng.mode === 'shutter_drag' ? 'rgba(255, 250, 242, 0.34)' : 'rgba(255, 250, 240, 0.24)');
          grad.addColorStop(1, 'rgba(255, 250, 240, 0.04)');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      applyPostOverlaysAndCinemaFx(ctx, targetCanvas, w, h, now, eng.fx, eng.pro);
      renderAnalogViewfinderAndGuides(ctx, w, h, now, eng.pro, eng.light.exposure, eng.avgSceneLum, false, true);
    },
    []
  );

  const downloadAsset = useCallback(
    async (canvasOrUrl: HTMLCanvasElement | string, filename: string) => {
      try {
        let blob: Blob | null = null;
        if (typeof canvasOrUrl === 'string') {
          const res = await fetch(canvasOrUrl);
          blob = await res.blob();
        } else {
          blob = await new Promise<Blob | null>((resolve) => canvasOrUrl.toBlob(resolve, 'image/png'));
        }
        if (!blob) return;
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

  const captureSnapshotNow = useCallback(
    (flashFill: boolean, warmToneFlash: boolean, toastText: string) => {
      const capCanvas = captureCanvasRef.current;
      const srcCanvas = srcCanvasRef.current;
      if (!capCanvas || !srcCanvas) return;

      const eng = engineRef.current;
      playBeep(1120, 0.06, 0.07);

      renderCleanExportFrame(capCanvas, flashFill, warmToneFlash);
      const stillDataUrl = capCanvas.toDataURL('image/png');
      const isMotionCapture = eng.dialMode === 'motion_photo' || eng.pro.motionPhoto;
      const preFrames = isMotionCapture ? [...eng.motionRing].slice(-10) : [];
      const frames = preFrames.length > 0 ? [...preFrames, stillDataUrl] : [stillDataUrl];
      const filmCode = FILTER_CATALOG.find((f) => f.id === eng.mode)?.code || eng.mode.toUpperCase();
      const captureId = Date.now();

      const item: CaptureItem = {
        id: captureId,
        timestamp: new Date().toLocaleTimeString(),
        kind: 'photo',
        primaryUrl: stillDataUrl,
        frames,
        isMotion: isMotionCapture || frames.length > 1,
        filmCode,
      };
      setCaptures((prev) => [item, ...prev].slice(0, 20));

      if (isMotionCapture) {
        eng.postBurst = { captureId, remaining: 6, lastTick: performance.now() };
      }

      showToast(isMotionCapture ? 'Motion Photo captured' : toastText);
    },
    [playBeep, renderCleanExportFrame, showToast]
  );

  const executeImmediateShutterCapture = useCallback(() => {
    const capCanvas = captureCanvasRef.current;
    const srcCanvas = srcCanvasRef.current;
    if (!capCanvas || !srcCanvas) return;
    if (capturingFlashRef.current) return;

    const eng = engineRef.current;
    const isShutterDrag = eng.mode === 'shutter_drag';
    const useFlash = eng.flashMode === 'on' || (eng.flashMode === 'auto' && (eng.avgSceneLum < 92 || isShutterDrag));

    if (!useFlash) {
      setFlashActive(true);
      setTimeout(() => setFlashActive(false), 95);
      captureSnapshotNow(false, false, isShutterDrag ? 'Shutter Drag captured' : 'Photo captured');
      return;
    }

    capturingFlashRef.current = true;
    const isFrontFacing = eng.facingMode === 'user';

    const fireCaptureWithRearCurtain = () => {
      if (isFrontFacing) {
        // Front-facing mobile/desktop Retina Flash: white screen glow only occurs for front camera flash photos
        setRetinaFlashActive(true);
        const preDelayMs = eng.inputType === 'webcam' ? 280 : 120;
        setTimeout(() => {
          captureSnapshotNow(true, true, isShutterDrag ? 'Shutter Drag captured' : 'Warm Flash captured');
          setTimeout(() => {
            setRetinaFlashActive(false);
            capturingFlashRef.current = false;
          }, 180);
        }, preDelayMs);
        return;
      }

      // Rear camera: trigger physical hardware torch when available, never flash white screen
      void (async () => {
        const torchLit = eng.inputType === 'webcam' ? await setTrackTorch(true) : false;

        if (!torchLit) {
          setFlashActive(true);
        }

        const preDelayMs = torchLit ? 260 : 95;
        setTimeout(() => {
          captureSnapshotNow(!torchLit, false, isShutterDrag ? 'Shutter Drag captured' : 'Flash frame captured');
          setTimeout(() => {
            if (torchLit) void setTrackTorch(false);
            setFlashActive(false);
            capturingFlashRef.current = false;
          }, 120);
        }, preDelayMs);
      })();
    };

    if (isShutterDrag && eng.inputType === 'webcam') {
      // Rear-curtain shutter drag: allow ~320ms ambient trail integration before firing flash
      showToast('Shutter Drag · 1/4s...');
      setTimeout(fireCaptureWithRearCurtain, 320);
    } else {
      fireCaptureWithRearCurtain();
    }
  }, [captureSnapshotNow, hwTorchSupported, setTrackTorch, showToast]);

  const stopVideoRecording = useCallback(() => {
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== 'inactive') {
      mr.stop();
    }
    void setTrackTorch(false);
    setRetinaFlashActive(false);
    setIsRecording(false);
  }, [setTrackTorch]);

  const startVideoRecording = useCallback(() => {
    const out = outCanvasRef.current;
    if (!out || typeof MediaRecorder === 'undefined') {
      showToast('Video recording unsupported in this browser');
      return;
    }
    try {
      const stream = out.captureStream(30);
      const mimeOptions = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      const mimeType = mimeOptions.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recordedChunksRef.current = [];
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
        };
        setCaptures((prev) => [item, ...prev].slice(0, 20));
        showToast('Vintage video reel saved to Gallery');
      };
      recorder.start(200);
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      setRecordingSeconds(0);
      if (engineRef.current.flashMode === 'on' && engineRef.current.inputType === 'webcam' && engineRef.current.facingMode === 'environment') {
        void setTrackTorch(true);
      }
      recTimerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
      playBeep(980, 0.06, 0.07);
      showToast('Recording vintage reel...');
    } catch {
      showToast('Could not start video recording');
    }
  }, [playBeep, setTrackTorch, showToast]);

  const startLongExposure = useCallback(() => {
    const comp = engineRef.current.computational;
    if (comp.leActive) {
      comp.leActive = false;
      setLeActive(false);
      executeImmediateShutterCapture();
      return;
    }
    comp.leActive = true;
    comp.leStart = performance.now();
    comp.leDurationMs =
      engineRef.current.pro.longExposure.duration === 'bulb'
        ? 60000
        : parseFloat(engineRef.current.pro.longExposure.duration) * 1000;
    comp.leAccR = null;
    comp.leFrames = 0;
    setLeActive(true);
    showToast('Long Exposure integrating...');
  }, [executeImmediateShutterCapture, showToast]);

  const handleShutterAction = useCallback(() => {
    if (captureKind === 'video') {
      if (isRecording) stopVideoRecording();
      else startVideoRecording();
      return;
    }

    const timerSec = pro.customTimerSec > 0 ? pro.customTimerSec : pro.timerSec;
    if (timerSec > 0) {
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
          executeImmediateShutterCapture();
        }
      }, 1000);
    } else {
      executeImmediateShutterCapture();
    }
  }, [
    captureKind,
    executeImmediateShutterCapture,
    isRecording,
    playBeep,
    pro.customTimerSec,
    pro.timerSec,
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
          stopLiveWebcam(true);
          const sc = srcCanvasRef.current;
          if (!sc) return;
          const maxDim = 960;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          sc.width = Math.max(32, Math.round(img.width * scale));
          sc.height = Math.max(32, Math.round(img.height * scale));
          const sctx = sc.getContext('2d', { willReadFrequently: true });
          sctx?.drawImage(img, 0, 0, sc.width, sc.height);
          engineRef.current.inputType = 'image';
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

  // Initialize offscreen buffers, saved prefs, demo portrait & 60fps loop
  useEffect(() => {
    srcCanvasRef.current = document.createElement('canvas');
    workCanvasRef.current = document.createElement('canvas');
    fxCanvasRef.current = document.createElement('canvas');
    effCanvasRef.current = document.createElement('canvas');
    captureCanvasRef.current = document.createElement('canvas');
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

    const pupils = generateDemoPortrait(srcCanvasRef.current, 640, 800);
    engineRef.current.eyes.lx = pupils.lx;
    engineRef.current.eyes.ly = pupils.ly;
    engineRef.current.eyes.rx = pupils.rx;
    engineRef.current.eyes.ry = pupils.ry;
    syncCanvasDimensions();

    const onResize = () => syncCanvasDimensions();
    window.addEventListener('resize', onResize);
    vid.addEventListener('loadedmetadata', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => syncCanvasDimensions());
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
            const { sw, sh } = getSourceDims();
            const sourceAspect = sw / Math.max(1, sh);
            const targetAspect = getTargetAspect(sw, sh, eng.pro.aspectRatio, eng.mode);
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
            const isCenteredAnchor = Math.hypot(fc.anchorX - 0.5, fc.anchorY - 0.5) < 0.06;
            const hwCovered =
              eng.inputType === 'webcam' && eng.hardwareZoom.supported && isCenteredAnchor
                ? Math.min(eng.pro.zoom, eng.hardwareZoom.max)
                : 1.0;
            const digitalZoom = Math.max(1.0, eng.pro.zoom / hwCovered);
            let baseCropW = sw;
            let baseCropH = sh;
            if (sourceAspect > targetAspect) {
              baseCropW = sh * targetAspect;
            } else if (sourceAspect < targetAspect) {
              baseCropH = sw / targetAspect;
            }
            const baseCropX = (sw - baseCropW) * 0.5;
            const baseCropY = (sh - baseCropH) * 0.5;
            const cropW = baseCropW / digitalZoom;
            const cropH = baseCropH / digitalZoom;
            const anchorPxX = baseCropX + fc.anchorX * baseCropW;
            const anchorPxY = baseCropY + fc.anchorY * baseCropH;
            const cropX = Math.max(baseCropX, Math.min(baseCropX + baseCropW - cropW, anchorPxX - cropW * 0.5));
            const cropY = Math.max(baseCropY, Math.min(baseCropY + baseCropH - cropH, anchorPxY - cropH * 0.5));
            const isMirrored = eng.inputType === 'webcam' && eng.facingMode === 'user';

            fc.lastCropX = cropX;
            fc.lastCropY = cropY;
            fc.lastCropW = cropW;
            fc.lastCropH = cropH;
            fc.lastBaseX = baseCropX;
            fc.lastBaseY = baseCropY;
            fc.lastBaseW = baseCropW;
            fc.lastBaseH = baseCropH;
            fc.lastMirrored = isMirrored;

            const focusPxX = baseCropX + fc.sourceX * baseCropW;
            const focusPxY = baseCropY + fc.sourceY * baseCropH;
            const projX = (focusPxX - cropX) / Math.max(1, cropW);
            const projY = (focusPxY - cropY) / Math.max(1, cropH);
            const effFocus = {
              x: Math.max(0.02, Math.min(0.98, isMirrored ? 1 - projX : projX)),
              y: Math.max(0.02, Math.min(0.98, projY)),
            };
            fc.effectiveFocus = effFocus;

            if (eng.inputType === 'webcam' && webcamVideoRef.current && webcamVideoRef.current.readyState >= 2) {
              fxCtx.save();
              if (isMirrored) {
                fxCtx.translate(workW, 0);
                fxCtx.scale(-1, 1);
              }
              fxCtx.drawImage(webcamVideoRef.current, cropX, cropY, cropW, cropH, 0, 0, workW, workH);
              fxCtx.restore();
            } else {
              fxCtx.drawImage(srcC, cropX, cropY, cropW, cropH, 0, 0, workW, workH);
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
              eng.inputType !== 'webcam' &&
              (Math.abs(gazeAmpX) > 1e-5 || Math.abs(gazeAmpY) > 1e-5 || E.blink > 0.01);

            const eyeLxWork = (E.lx * sw - cropX) / Math.max(1, cropW);
            const eyeLyWork = (E.ly * sh - cropY) / Math.max(1, cropH);
            const eyeRxWork = (E.rx * sw - cropX) / Math.max(1, cropW);
            const eyeRyWork = (E.ry * sh - cropY) / Math.max(1, cropH);
            const eyeRadiusWork = E.radius * (baseCropW / Math.max(1, cropW));

            let lumAccum = 0;
            let lumSamples = 0;

            if (!useEyeWarp && (eng.style === 'standard' || eng.mode === 'original')) {
              oData.set(sData);
              for (let i = 0; i < sData.length; i += 64) {
                lumAccum += 0.299 * sData[i] + 0.587 * sData[i + 1] + 0.114 * sData[i + 2];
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

                  if (useEyeWarp) {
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
                  }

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

            applyCinemaProPreEffects(
              oData,
              workW,
              workH,
              now,
              effPro,
              eng.computational,
              () => {
                eng.computational.leActive = false;
                setLeActive(false);
                executeImmediateShutterCapture();
              },
              (elapsed, duration, frames) => {
                setLeProgress({
                  pct: Math.min(100, (elapsed / duration) * 100),
                  label:
                    eng.pro.longExposure.duration === 'bulb'
                      ? `BULB ${(elapsed / 1000).toFixed(1)}s (${frames}f)`
                      : `LONG EXP ${(elapsed / 1000).toFixed(1)}s`,
                });
              },
              eng.mode
            );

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

            // Sample Motion Photo pre-shutter frames strictly when in MOTION PHOTO mode
            const motionBuffering = eng.dialMode === 'motion_photo' && !eng.isRecording;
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
            renderAnalogViewfinderAndGuides(
              outCtx,
              w,
              h,
              now,
              effPro,
              eng.light.exposure + shiftMeta.meterShift,
              eng.avgSceneLum,
              eng.isRecording,
              false
            );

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
          }
        }
      } catch (err) {
        console.error('Render guard:', err);
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      vid.removeEventListener('loadedmetadata', onResize);
      ro?.disconnect();
      stopLiveWebcam(true);
    };
  }, [executeImmediateShutterCapture, getSourceDims, getTargetAspect, stopLiveWebcam, syncCanvasDimensions]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName || '';
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleShutterAction();
      } else if (e.key === '[' || e.key === ']') {
        const idx = Math.max(0, FILTER_CATALOG.findIndex((f) => f.id === mode));
        const delta = e.key === '[' ? -1 : 1;
        const next = FILTER_CATALOG[(idx + delta + FILTER_CATALOG.length) % FILTER_CATALOG.length];
        selectFilmMode(next.id);
      } else if (e.key.toLowerCase() === 'g') {
        setPro((p) => ({ ...p, gridThirds: !p.gridThirds }));
      } else if (e.key.toLowerCase() === 'i') {
        setPro((p) => ({ ...p, falseColor: !p.falseColor }));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [handleShutterAction, mode, showToast]);

  // Continuous smooth ISO grain mapping
  const handleChangeIso = (iso: number) => {
    const rounded = Math.max(100, Math.min(3200, Math.round(iso)));
    setPro((p) => ({ ...p, isoGrain: rounded }));
    setFx((f) => ({ ...f, grain: computeGrainFromIso(rounded) }));
    showToast(`ISO ${rounded}`);
  };

  const handleSelectDialMode = (nextDial: CameraDialMode) => {
    setDialMode(nextDial);
    if (nextDial === 'video') {
      setCaptureKind('video');
      setStudio((s) => ({ ...s, shutter: 100 }));
      showToast('Video Mode');
    } else if (nextDial === 'motion_photo') {
      if (isRecording) stopVideoRecording();
      setCaptureKind('photo');
      setStudio((s) => ({ ...s, shutter: 100 }));
      setPro((p) => ({ ...p, motionPhoto: true }));
      showToast('Motion Photo On');
    } else {
      if (isRecording) stopVideoRecording();
      setCaptureKind('photo');
      setStudio((s) => ({ ...s, shutter: 100 }));
      showToast('Photo Mode');
    }
  };

  const cycleFlashMode = () => {
    autoShutterDragFlashRef.current = false;
    const seq: FlashMode[] = ['off', 'auto', 'on'];
    const next = seq[(seq.indexOf(flashMode) + 1) % seq.length];
    setFlashMode(next);
    showToast(`Flash: ${next.toUpperCase()}`);
  };

  const selectFilmMode = (id: string) => {
    setActivePresetId(null);
    engineRef.current.computational.sdR = null;
    engineRef.current.computational.sdG = null;
    engineRef.current.computational.sdB = null;
    engineRef.current.computational.sdPrevLum = null;
    if (id === 'shutter_drag') {
      if (flashMode === 'off') {
        autoShutterDragFlashRef.current = true;
        setFlashMode('on');
      }
      setMode('shutter_drag');
      showToast('Shutter Drag · Slow Shutter + Flash');
      return;
    }
    if (autoShutterDragFlashRef.current) {
      autoShutterDragFlashRef.current = false;
      setFlashMode('off');
    }
    setMode(id);
    const meta = FILTER_CATALOG.find((f) => f.id === id);
    if (meta) showToast(meta.label);
  };

  const applyCameraPreset = (preset: CameraPresetDefinition) => {
    engineRef.current.computational.sdR = null;
    engineRef.current.computational.sdG = null;
    engineRef.current.computational.sdB = null;
    engineRef.current.computational.sdPrevLum = null;
    autoShutterDragFlashRef.current = false;

    const wbKey = preset.wbPreset || 'auto';
    const wb = WB_PRESETS[wbKey] || WB_PRESETS.auto;
    const defFx = createDefaultFxState();
    const defColor = createDefaultColorState();
    const targetIso = preset.isoGrain || 400;
    const isoGrainMap = computeGrainFromIso(targetIso);

    setMode(preset.mode);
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
        motionPhoto: prev.motionPhoto,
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

  const resetCameraPreset = () => {
    engineRef.current.computational.sdR = null;
    engineRef.current.computational.sdG = null;
    engineRef.current.computational.sdB = null;
    engineRef.current.computational.sdPrevLum = null;
    autoShutterDragFlashRef.current = false;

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
        motionPhoto: prev.motionPhoto,
      };
    });
    showToast('Camera reset to Default');
  };

  const toggleHdrMode = () => {
    setHdrEnabled((v) => {
      const next = !v;
      showToast(next ? 'HDR On' : 'HDR Off');
      return next;
    });
  };

  const cycleTimerMode = () => {
    const seq = [0, 3, 5, 10];
    const next = seq[(seq.indexOf(pro.timerSec) + 1) % seq.length];
    setPro((p) => ({ ...p, timerSec: next }));
    showToast(next === 0 ? 'Timer: Off' : `Timer: ${next}s`);
  };

  const stepFilmMode = (delta: number) => {
    const idx = Math.max(0, FILTER_CATALOG.findIndex((f) => f.id === mode));
    const next = FILTER_CATALOG[(idx + delta + FILTER_CATALOG.length) % FILTER_CATALOG.length];
    selectFilmMode(next.id);
  };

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
      showToast('Focus & exposure calibrated');
    }
  };

  const revealFocusHud = () => {
    setFocusHudVisible(true);
    if (focusHudTimerRef.current) clearTimeout(focusHudTimerRef.current);
    focusHudTimerRef.current = setTimeout(() => setFocusHudVisible(false), 3200);
  };

  const activeBottomPanel = filterCarouselOpen ? 'filters' : activeDrawer;

  return (
    <div className="h-[100dvh] [@media(max-height:540px)]:h-auto [@media(max-height:540px)]:min-h-[100dvh] w-full overflow-hidden [@media(max-height:540px)]:overflow-y-auto flex flex-col bg-black text-white select-none">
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
        isLiveCam={isLiveCam}
        facingMode={facingMode}
        isRecording={isRecording}
        recordingSeconds={recordingSeconds}
        showClock={captureKind === 'video' || isRecording}
        flashMode={flashMode}
        hdrEnabled={hdrEnabled}
        timerSec={pro.timerSec}
        onCycleFlash={cycleFlashMode}
        onToggleHdr={toggleHdrMode}
        onCycleTimer={cycleTimerMode}
        onUploadClick={() => fileInputRef.current?.click()}
        onToggleLiveCam={() => (isLiveCam ? stopLiveWebcam(false) : startLiveWebcam())}
        onFlipCamera={flipCameraLens}
        onSavePng={() => {
          if (captureCanvasRef.current) {
            renderCleanExportFrame(captureCanvasRef.current);
            downloadAsset(captureCanvasRef.current, `ascii-cam-${mode}-${Date.now()}.png`);
          }
        }}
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
          if ((e.target as HTMLElement).closest('aside')) return;
          const step = e.deltaY < 0 ? 0.15 : -0.15;
          setZoomLevel(pro.zoom + step);
        }}
        className="relative flex-1 min-w-0 min-h-[240px] bg-black flex flex-col items-center justify-center px-1 sm:px-3 py-1 overflow-hidden"
      >
        {/* Subtle LIVE indicator when Motion Photo mode is active */}
        {dialMode === 'motion_photo' && !pro.falseColor && (
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-black/65 backdrop-blur-sm text-[10px] font-semibold tracking-[0.12em] uppercase text-[#facc15] pointer-events-none">
            <span className="w-1.5 h-1.5 rounded-full bg-[#facc15] animate-pulse" />
            <span>LIVE</span>
          </div>
        )}

        {/* False Color IRE Legend (shown only when IRE meter is enabled in Optics) */}
        {pro.falseColor && (
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3 py-1 rounded-full bg-black/75 backdrop-blur-sm text-[10px] font-mono text-zinc-200 whitespace-nowrap overflow-x-auto max-w-[calc(100%-24px)]">
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#7c3aed]" />&lt;5%</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#06b6d4]" />25%</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#22c55e]" />50%</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#f472b6]" />66%</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-xs bg-[#ef4444]" />&gt;94%</span>
          </div>
        )}

        {/* Long Exposure Progress Bar */}
        {leActive && (
          <div className="absolute top-10 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-3 py-1.5 rounded-full bg-black/80 text-xs font-mono text-[#facc15]">
            <span>{leProgress.label}</span>
            <div className="w-20 h-1 rounded-full bg-zinc-800 overflow-hidden">
              <div className="h-full bg-[#facc15]" style={{ width: `${leProgress.pct}%` }} />
            </div>
            <button
              type="button"
              onClick={() => {
                engineRef.current.computational.leActive = false;
                setLeActive(false);
              }}
              className="text-[10px] underline cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Live Viewfinder Canvas (Unobstructed, Clean) */}
        <canvas
          ref={outCanvasRef}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            const nx = Math.max(0.04, Math.min(0.96, (e.clientX - rect.left) / rect.width));
            const ny = Math.max(0.04, Math.min(0.96, (e.clientY - rect.top) / rect.height));
            const fc = engineRef.current.focusCrop;
            const dispU = fc.lastMirrored ? 1 - nx : nx;
            const dispV = ny;
            const px = fc.lastCropX + dispU * fc.lastCropW;
            const py = fc.lastCropY + dispV * fc.lastCropH;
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
            }));
            revealFocusHud();
          }}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            engineRef.current.eyes.cursorX = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width - 0.5) * 2));
            engineRef.current.eyes.cursorY = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height - 0.5) * 2));
          }}
          onDoubleClick={flipCameraLens}
          className="block bg-black cursor-crosshair"
        />

        {/* Ephemeral Inline Exposure Scrubber (appears briefly on tap-to-focus) */}
        {focusHudVisible && (
          <div
            onPointerDown={revealFocusHud}
            className="mt-1.5 flex items-center gap-2.5 px-3 py-1 rounded-full bg-black/65 backdrop-blur-md z-10 w-52"
          >
            <span className="text-[10px] font-mono text-[#facc15] shrink-0">EV</span>
            <input
              type="range"
              min={-3}
              max={3}
              step={0.1}
              value={light.exposure}
              onChange={(e) => {
                revealFocusHud();
                setLight((l) => ({ ...l, exposure: parseFloat(e.target.value) }));
              }}
              className="analog-slider flex-1"
              aria-label="Quick Exposure Compensation"
            />
            <span className="text-[10px] font-mono text-zinc-200 tabular-nums w-8 text-right shrink-0">
              {light.exposure > 0 ? `+${light.exposure.toFixed(1)}` : light.exposure.toFixed(1)}
            </span>
          </div>
        )}

        {/* Minimal Zoom Selector Strip near bottom edge of preview */}
        <div ref={hudRef} className="mt-1.5 flex items-center justify-center z-10 px-1">
          <div className="flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-black/50 backdrop-blur-sm">
            {pro.zoomShortcuts.map((z) => {
              const active = Math.abs(pro.zoom - z) < 0.08;
              return (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoomLevel(z)}
                  className={`h-6 px-2 rounded-full text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap ${
                    active ? 'text-[#facc15] font-semibold bg-white/10' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {z}×
                </button>
              );
            })}
            {isLiveCam && hwZoomSupported && (
              <span className="text-[9px] font-mono text-zinc-500 pl-1">OPT</span>
            )}
          </div>
        </div>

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

        {/* Mechanical Shutter Blink (non-white; white flash is front-camera Retina Flash only) */}
        <div
          className={`fixed inset-0 bg-black pointer-events-none z-[70] transition-opacity duration-75 ${
            flashActive ? 'opacity-70' : 'opacity-0'
          }`}
          aria-hidden="true"
        />

        {/* Front-Facing Warm-Toned Retina Screen Flash */}
        <div
          className={`fixed inset-0 pointer-events-none z-[70] transition-opacity duration-150 ${
            retinaFlashActive ? 'opacity-100' : 'opacity-0'
          }`}
          style={{
            background: 'radial-gradient(circle at center, #fffaf0 0%, #fff2dc 55%, #ffe6c2 100%)',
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
          exposureEv={light.exposure}
          flashMode={flashMode}
          hdrEnabled={hdrEnabled}
          leActive={leActive}
          onClose={() => setActiveDrawer('none')}
          onResetPro={() => {
            engineRef.current.focusCrop.sourceX = 0.5;
            engineRef.current.focusCrop.sourceY = 0.44;
            engineRef.current.focusCrop.anchorX = 0.5;
            engineRef.current.focusCrop.anchorY = 0.44;
            engineRef.current.focusCrop.effectiveFocus = { x: 0.5, y: 0.44 };
            setPro(createDefaultProState());
            showToast('Optics reset');
          }}
          onUpdatePro={(updater) => setPro(updater)}
          onChangeExposure={(ev) => setLight((l) => ({ ...l, exposure: ev }))}
          onChangeIso={handleChangeIso}
          onSetZoom={setZoomLevel}
          onStartLongExp={startLongExposure}
          onClearLightTrails={() => {
            engineRef.current.computational.ltR = null;
            showToast('Light trails cleared');
          }}
          onAutoCalibrate={autoCalibrateSubject}
          onCycleFlash={cycleFlashMode}
          onToggleHdr={toggleHdrMode}
        />

        <PresetsDrawer
          open={activeDrawer === 'presets'}
          presets={[...customPresets, ...CAMERA_PRESETS]}
          activePresetId={activePresetId}
          onClose={() => setActiveDrawer('none')}
          onSelectPreset={applyCameraPreset}
          onCreatePreset={createCustomPreset}
          onDeletePreset={deleteCustomPreset}
          onResetPreset={resetCameraPreset}
        />
      </main>

      {/* LIVE IPHONE-STYLE HORIZONTAL FILTER CAROUSEL */}
      <FilterCarousel
        open={filterCarouselOpen}
        mode={mode}
        isLiveCam={isLiveCam}
        sourceCanvasRef={srcCanvasRef}
        webcamVideoRef={webcamVideoRef}
        inputType={engineRef.current.inputType}
        facingMode={facingMode}
        onSelectMode={selectFilmMode}
        onClose={() => setFilterCarouselOpen(false)}
      />

      {/* BOTTOM CLASSIC IPHONE 6 SHUTTER, 3-MODE DIAL & ENTRY LINKS */}
      <BottomShutterBar
        dialMode={dialMode}
        captureKind={captureKind}
        isRecording={isRecording}
        captures={captures}
        activePanel={activeBottomPanel}
        onSelectDialMode={handleSelectDialMode}
        onShutterAction={handleShutterAction}
        onOpenGallery={() => setGalleryOpen(true)}
        onOpenFilters={() => {
          setActiveDrawer('none');
          setFilterCarouselOpen((v) => !v);
        }}
        onToggleOptics={() => {
          setFilterCarouselOpen(false);
          setActiveDrawer((d) => (d === 'optics' ? 'none' : 'optics'));
        }}
        onToggleDarkroom={() => {
          setFilterCarouselOpen(false);
          setDarkroomTab('filters');
          setDarkroomTabNonce((n) => n + 1);
          setActiveDrawer((d) => (d === 'darkroom' ? 'none' : 'darkroom'));
        }}
        onTogglePresets={() => {
          setFilterCarouselOpen(false);
          setActiveDrawer((d) => (d === 'presets' ? 'none' : 'presets'));
        }}
      />

      {/* CONTACT SHEET GALLERY */}
      <GalleryModal
        open={galleryOpen}
        captures={captures}
        onClose={() => setGalleryOpen(false)}
        onDownloadAsset={(url, name) => downloadAsset(url, name)}
        onExportMotionStrip={async (item) => {
          const cap = captureCanvasRef.current;
          if (!cap || item.frames.length <= 1) return;
          const count = Math.min(6, item.frames.length);
          const step = Math.max(1, Math.floor(item.frames.length / count));
          const imgs = await Promise.all(
            Array.from({ length: count }, (_, idx) => {
              return new Promise<HTMLImageElement>((res) => {
                const im = new Image();
                im.onload = () => res(im);
                im.src = item.frames[Math.min(item.frames.length - 1, idx * step)];
              });
            })
          );
          const fw = imgs[0].width;
          const fh = imgs[0].height;
          cap.width = fw * count;
          cap.height = fh;
          const cctx = cap.getContext('2d', { alpha: false });
          if (cctx) {
            imgs.forEach((im, i) => cctx.drawImage(im, i * fw, 0, fw, fh));
            downloadAsset(cap, `ascii-cam-contact-strip-${Date.now()}.png`);
          }
        }}
      />
    </div>
  );
}
