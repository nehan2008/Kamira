import { FaceDetector, FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { area, Box, clamp, Detection, iou, Point2D } from './faceTrackMath';
import type { WorkerInMessage, WorkerOutMessage } from './trackingWorker';

// Pinned to match the installed @mediapipe/tasks-vision version in package.json
export const MEDIAPIPE_TASKS_VISION_VERSION = '1.4.0';
export const MEDIAPIPE_WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_TASKS_VISION_VERSION}/wasm`;

export const FACE_MODEL_PRIMARY_URL =
  'https://huggingface.co/litert-community/MediaPipe-FaceDetector-BlazeFace-Full-Range/resolve/main/blaze_face_full_range.tflite';
export const FACE_MODEL_FALLBACK_URL =
  'https://huggingface.co/litert-community/MediaPipe-FaceDetector-BlazeFace-Short-Range/resolve/main/blaze_face_short_range.tflite';
export const HAND_MODEL_URL =
  'https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full/resolve/main/hand_landmarker.task';

export type TrackerLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface TrackingCallbacks {
  onFaceResult: (dets: Detection[], lockEpoch: number, detectMs: number) => void;
  onHandResult: (hand: Point2D[] | null, lockEpoch: number) => void;
}

export interface SubmitFrameOptions {
  lockBox: Box | null;
  lockEpoch: number;
  lastLockMissed: boolean;
  handActive: boolean;
  nowMs?: number;
}

const TARGET_MAX_DIM = 448;
const HAND_ACTIVE_INTERVAL_MS = 55;
const HAND_IDLE_INTERVAL_MS = 140;
const NEAR_RETRY_INTERVAL_MS = 200;

const TFLITE_BENIGN_STDERR_RE =
  /^(?:INFO:\s*Created TensorFlow Lite XNNPACK delegate|WARNING:\s*(?:All log messages before absl::InitializeLog|Logging before InitGoogleLogging))/;

let tfliteConsoleFilterInstalled = false;

/**
 * MediaPipe's Emscripten WASM wrapper binds `var err = console.error.bind(console)` on init,
 * emitting benign C++ TFLite `INFO:` messages (like XNNPACK delegate creation) to `console.error`.
 * Demote only those known informational prefixes to `console.info` while keeping all real errors untouched.
 */
export function installTfliteConsoleFilter(): void {
  if (tfliteConsoleFilterInstalled || typeof console === 'undefined' || typeof console.error !== 'function') {
    return;
  }
  tfliteConsoleFilterInstalled = true;
  const origError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    const first = args[0];
    if (typeof first === 'string' && TFLITE_BENIGN_STDERR_RE.test(first.trim())) {
      console.info(...args);
      return;
    }
    origError(...args);
  };
}

function computeNearCropRect(fw: number, fh: number, box: Box) {
  const bw = Math.max(1, box[2] - box[0]);
  const bh = Math.max(1, box[3] - box[1]);
  const side = Math.max(160, 4.5 * Math.max(bw, bh));
  const cx = (box[0] + box[2]) / 2;
  const cy = (box[1] + box[3]) / 2;
  const x0 = Math.trunc(clamp(cx - side / 2, 0, Math.max(0, fw - side)));
  const y0 = Math.trunc(clamp(cy - side / 2, 0, Math.max(0, fh - side)));
  const cw = Math.max(1, Math.min(fw - x0, Math.trunc(side)));
  const ch = Math.max(1, Math.min(fh - y0, Math.trunc(side)));
  return { x0, y0, cw, ch };
}

export class MediaPipeTrackers {
  // Worker-mode state
  private worker: Worker | null = null;
  private usingWorker = false;
  private pendingCapture = false;
  private inFlightSeq = 0;
  private completedSeq = 0;
  private seqCounter = 0;
  private epoch = 1;
  private frameStartTimes = new Map<number, number>();

  // Main-thread async fallback state (only used when Worker/OffscreenCanvas is unsupported)
  private videoFaceDetector: FaceDetector | null = null;
  private imageFaceDetector: FaceDetector | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private workCanvas: HTMLCanvasElement | null = null;
  private nearCanvas: HTMLCanvasElement | null = null;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private fallbackBusy = false;
  private lastFaceTs = 0;
  private lastHandTs = 0;

  private initPromise: Promise<void> | null = null;
  private disposed = false;
  private callbacks: TrackingCallbacks | null = null;
  private lastHandSubmitAt = 0;
  private lastNearAt = 0;

  status: TrackerLoadStatus = 'idle';
  faceModelVariant: 'full-range' | 'short-range' | null = null;
  handEnabled = false;
  errorMessage: string | null = null;
  handErrorMessage: string | null = null;
  lastDetectMs = 0;

  setCallbacks(callbacks: TrackingCallbacks | null): void {
    this.callbacks = callbacks;
  }

  get isBusy(): boolean {
    if (this.usingWorker) {
      return this.pendingCapture || this.inFlightSeq > this.completedSeq;
    }
    return this.fallbackBusy;
  }

  invalidateStream(): void {
    this.epoch += 1;
    this.pendingCapture = false;
    this.lastHandSubmitAt = 0;
    this.lastNearAt = 0;
    if (this.fallbackTimer !== null) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    this.fallbackBusy = false;
  }

  async init(): Promise<void> {
    if (this.status === 'ready') return;
    if (this.initPromise) return this.initPromise;

    this.status = 'loading';
    this.errorMessage = null;
    this.handErrorMessage = null;

    this.initPromise = (async () => {
      try {
        installTfliteConsoleFilter();

        const canUseWorker =
          typeof Worker !== 'undefined' &&
          typeof OffscreenCanvas !== 'undefined' &&
          typeof createImageBitmap !== 'undefined';

        if (canUseWorker) {
          try {
            await this.initWorker();
            if (this.disposed) return;
            this.usingWorker = true;
            this.status = 'ready';
            return;
          } catch (workerErr) {
            console.warn('Worker face tracking unavailable, falling back to async main-thread scheduler:', workerErr);
            this.cleanupWorker();
          }
        }

        await this.initMainThreadFallback();
        if (this.disposed) return;
        this.usingWorker = false;
        this.status = 'ready';
      } catch (err) {
        this.status = 'error';
        this.errorMessage =
          err instanceof Error
            ? `Face detection model failed to load: ${err.message}`
            : 'Face detection model failed to load';
        this.initPromise = null;
        throw err;
      }
    })();

    return this.initPromise;
  }

  private initWorker(): Promise<void> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./trackingWorker.ts', import.meta.url), { type: 'module' });
      this.worker = worker;
      let settled = false;

      worker.onmessage = (ev: MessageEvent<WorkerOutMessage>) => {
        const msg = ev.data;
        if (!msg) return;

        if (msg.type === 'ready') {
          this.faceModelVariant = msg.variant;
          this.handEnabled = msg.handEnabled;
          this.handErrorMessage = msg.handErrorMessage;
          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }

        if (msg.type === 'error') {
          if (!settled) {
            settled = true;
            reject(new Error(msg.message));
          }
          return;
        }

        if (msg.type === 'done') {
          this.completedSeq = Math.max(this.completedSeq, msg.seq);
          this.frameStartTimes.delete(msg.seq);
          return;
        }

        if (this.disposed || msg.epoch !== this.epoch) {
          return;
        }

        if (msg.type === 'face') {
          const startedAt = this.frameStartTimes.get(msg.seq);
          const detectMs = startedAt !== undefined ? Math.max(0, performance.now() - startedAt) : this.lastDetectMs;
          this.lastDetectMs = detectMs;
          this.callbacks?.onFaceResult(msg.dets, msg.lockEpoch, detectMs);
          return;
        }

        if (msg.type === 'hand') {
          this.callbacks?.onHandResult(msg.hand, msg.lockEpoch);
        }
      };

      worker.onerror = (ev) => {
        const err = new Error(ev.message || 'Tracking worker error');
        if (!settled) {
          settled = true;
          reject(err);
        }
      };

      const initMsg: WorkerInMessage = {
        type: 'init',
        wasmUrl: MEDIAPIPE_WASM_URL,
        primaryFaceModelUrl: FACE_MODEL_PRIMARY_URL,
        fallbackFaceModelUrl: FACE_MODEL_FALLBACK_URL,
        handModelUrl: HAND_MODEL_URL,
      };
      worker.postMessage(initMsg);
    });
  }

  private async initMainThreadFallback(): Promise<void> {
    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
    if (this.disposed) return;

    let activeFaceModelUrl = FACE_MODEL_PRIMARY_URL;
    let variant: 'full-range' | 'short-range' = 'full-range';

    const createFacePair = async (modelAssetPath: string) => {
      const videoDet = await FaceDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath },
        runningMode: 'VIDEO',
        minDetectionConfidence: 0.6,
        minSuppressionThreshold: 0.3,
      });
      const imageDet = await FaceDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.6,
        minSuppressionThreshold: 0.3,
      });
      return { videoDet, imageDet };
    };

    try {
      const pair = await createFacePair(activeFaceModelUrl);
      if (this.disposed) {
        pair.videoDet.close();
        pair.imageDet.close();
        return;
      }
      this.videoFaceDetector = pair.videoDet;
      this.imageFaceDetector = pair.imageDet;
    } catch (primaryErr) {
      console.warn('BlazeFace Full-Range failed, falling back to Short-Range:', primaryErr);
      activeFaceModelUrl = FACE_MODEL_FALLBACK_URL;
      variant = 'short-range';
      const fallbackPair = await createFacePair(activeFaceModelUrl);
      if (this.disposed) {
        fallbackPair.videoDet.close();
        fallbackPair.imageDet.close();
        return;
      }
      this.videoFaceDetector = fallbackPair.videoDet;
      this.imageFaceDetector = fallbackPair.imageDet;
    }
    this.faceModelVariant = variant;

    try {
      const hl = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: HAND_MODEL_URL },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      if (this.disposed) {
        hl.close();
        return;
      }
      this.handLandmarker = hl;
      this.handEnabled = true;
    } catch (handErr) {
      this.handEnabled = false;
      this.handErrorMessage =
        handErr instanceof Error
          ? `Hand pinch model failed to load: ${handErr.message}`
          : 'Hand pinch model failed to load';
      console.warn(this.handErrorMessage, handErr);
    }
  }

  private monotonicFaceTs(nowMs: number): number {
    const ts = Math.max(this.lastFaceTs + 0.05, nowMs);
    this.lastFaceTs = ts;
    return ts;
  }

  private monotonicHandTs(nowMs: number): number {
    const ts = Math.max(this.lastHandTs + 0.05, nowMs);
    this.lastHandTs = ts;
    return ts;
  }

  private static toDetections(
    raw: ReturnType<FaceDetector['detectForVideo']>['detections'],
    w: number,
    h: number,
    scaleX = 1,
    scaleY = 1,
    offsetX = 0,
    offsetY = 0
  ): Detection[] {
    const out: Detection[] = [];
    for (const det of raw) {
      const bb = det.boundingBox;
      if (!bb) continue;
      const box: Box = [
        clamp(bb.originX * scaleX + offsetX, 0, w),
        clamp(bb.originY * scaleY + offsetY, 0, h),
        clamp((bb.originX + bb.width) * scaleX + offsetX, 0, w),
        clamp((bb.originY + bb.height) * scaleY + offsetY, 0, h),
      ];
      if (area(box) > 16) {
        const conf = det.categories?.[0]?.score ?? 0.6;
        out.push({ box, conf });
      }
    }
    return out;
  }

  /**
   * Non-blocking frame submission (latest-frame-wins).
   * Returns true if accepted for async processing, false if dropped (busy or unready).
   */
  submitFrame(video: HTMLVideoElement, opts: SubmitFrameOptions): boolean {
    if (this.disposed || this.status !== 'ready' || this.isBusy) {
      return false;
    }
    if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return false;
    }

    const nowMs = opts.nowMs ?? performance.now();
    const fw = video.videoWidth;
    const fh = video.videoHeight;

    // Decide whether HandLandmarker should run on this tick (only while locked, adaptive throttle)
    let runHand = false;
    if (opts.lockBox !== null && this.handEnabled) {
      const handInterval = opts.handActive ? HAND_ACTIVE_INTERVAL_MS : HAND_IDLE_INTERVAL_MS;
      if (nowMs - this.lastHandSubmitAt >= handInterval) {
        runHand = true;
        this.lastHandSubmitAt = nowMs;
      }
    }

    // Decide whether targeted crop recovery (`near`) should be prepared (ONLY when missed & throttled)
    let nearCrop: { x0: number; y0: number; cw: number; ch: number } | null = null;
    if (opts.lockBox !== null && opts.lastLockMissed && nowMs - this.lastNearAt >= NEAR_RETRY_INTERVAL_MS) {
      const candidate = computeNearCropRect(fw, fh, opts.lockBox);
      if (candidate.cw < fw * 0.9 || candidate.ch < fh * 0.9) {
        nearCrop = candidate;
        this.lastNearAt = nowMs;
      }
    }

    const maxDim = Math.max(fw, fh);
    const scale = maxDim > TARGET_MAX_DIM ? TARGET_MAX_DIM / maxDim : 1;
    const tw = Math.max(64, Math.round(fw * scale));
    const th = Math.max(64, Math.round(fh * scale));

    if (this.usingWorker && this.worker) {
      return this.submitToWorker(video, fw, fh, tw, th, opts, runHand, nearCrop, nowMs);
    }
    return this.submitToMainThreadFallback(video, fw, fh, tw, th, opts, runHand, nearCrop, nowMs);
  }

  private submitToWorker(
    video: HTMLVideoElement,
    fw: number,
    fh: number,
    tw: number,
    th: number,
    opts: SubmitFrameOptions,
    runHand: boolean,
    nearCrop: { x0: number; y0: number; cw: number; ch: number } | null,
    nowMs: number
  ): boolean {
    const worker = this.worker;
    if (!worker) return false;

    const capturedEpoch = this.epoch;
    this.pendingCapture = true;

    const captureFull = createImageBitmap(video, 0, 0, fw, fh, {
      resizeWidth: tw,
      resizeHeight: th,
      resizeQuality: 'low',
    }).catch(() => createImageBitmap(video));

    const captureCrop = nearCrop
      ? createImageBitmap(video, nearCrop.x0, nearCrop.y0, nearCrop.cw, nearCrop.ch, {
          resizeWidth: Math.min(nearCrop.cw, 320),
          resizeHeight: Math.min(nearCrop.ch, 320),
          resizeQuality: 'low',
        }).catch(() => undefined)
      : Promise.resolve(undefined);

    void Promise.all([captureFull, captureCrop])
      .then(([bitmap, cropBitmap]) => {
        this.pendingCapture = false;
        if (this.disposed || !this.worker || capturedEpoch !== this.epoch) {
          bitmap.close();
          cropBitmap?.close();
          return;
        }

        const seq = ++this.seqCounter;
        this.inFlightSeq = seq;
        this.frameStartTimes.set(seq, performance.now());

        const lockBoxCopy: Box | null = opts.lockBox
          ? [opts.lockBox[0], opts.lockBox[1], opts.lockBox[2], opts.lockBox[3]]
          : null;

        const msg: WorkerInMessage = {
          type: 'frame',
          seq,
          epoch: capturedEpoch,
          lockEpoch: opts.lockEpoch,
          timestampMs: nowMs,
          fw,
          fh,
          bitmap,
          lockBox: lockBoxCopy,
          runHand,
          ...(cropBitmap && nearCrop
            ? {
                cropBitmap,
                cropOffsetX: nearCrop.x0,
                cropOffsetY: nearCrop.y0,
                cropWidth: nearCrop.cw,
                cropHeight: nearCrop.ch,
              }
            : {}),
        };
        const transfers: Transferable[] = cropBitmap ? [bitmap, cropBitmap] : [bitmap];
        this.worker.postMessage(msg, transfers);
      })
      .catch(() => {
        this.pendingCapture = false;
      });

    return true;
  }

  private submitToMainThreadFallback(
    video: HTMLVideoElement,
    fw: number,
    fh: number,
    tw: number,
    th: number,
    opts: SubmitFrameOptions,
    runHand: boolean,
    nearCrop: { x0: number; y0: number; cw: number; ch: number } | null,
    nowMs: number
  ): boolean {
    if (!this.videoFaceDetector) return false;
    const capturedEpoch = this.epoch;
    this.fallbackBusy = true;

    if (!this.workCanvas) this.workCanvas = document.createElement('canvas');
    if (this.workCanvas.width !== tw || this.workCanvas.height !== th) {
      this.workCanvas.width = tw;
      this.workCanvas.height = th;
    }
    const wCtx = this.workCanvas.getContext('2d');
    if (!wCtx) {
      this.fallbackBusy = false;
      return false;
    }
    wCtx.drawImage(video, 0, 0, fw, fh, 0, 0, tw, th);

    let cropReady = false;
    if (nearCrop && this.imageFaceDetector) {
      if (!this.nearCanvas) this.nearCanvas = document.createElement('canvas');
      const cw = Math.min(nearCrop.cw, 320);
      const ch = Math.min(nearCrop.ch, 320);
      if (this.nearCanvas.width !== cw || this.nearCanvas.height !== ch) {
        this.nearCanvas.width = cw;
        this.nearCanvas.height = ch;
      }
      const nCtx = this.nearCanvas.getContext('2d');
      if (nCtx) {
        nCtx.drawImage(video, nearCrop.x0, nearCrop.y0, nearCrop.cw, nearCrop.ch, 0, 0, cw, ch);
        cropReady = true;
      }
    }

    const lockBoxCopy: Box | null = opts.lockBox
      ? [opts.lockBox[0], opts.lockBox[1], opts.lockBox[2], opts.lockBox[3]]
      : null;

    // Schedule outside the current requestAnimationFrame callback so preview paints first
    this.fallbackTimer = setTimeout(() => {
      this.fallbackTimer = null;
      if (this.disposed || capturedEpoch !== this.epoch || !this.videoFaceDetector || !this.workCanvas) {
        this.fallbackBusy = false;
        return;
      }

      const t0 = performance.now();
      const faceRes = this.videoFaceDetector.detectForVideo(this.workCanvas, this.monotonicFaceTs(nowMs));
      let dets = MediaPipeTrackers.toDetections(faceRes.detections, fw, fh, fw / tw, fh / th, 0, 0);

      if (lockBoxCopy && cropReady && this.nearCanvas && this.imageFaceDetector && nearCrop) {
        const matched = dets.some((d) => iou(lockBoxCopy, d.box) > 0.25);
        if (!matched) {
          const cropRes = this.imageFaceDetector.detect(this.nearCanvas);
          const found = MediaPipeTrackers.toDetections(
            cropRes.detections,
            fw,
            fh,
            nearCrop.cw / this.nearCanvas.width,
            nearCrop.ch / this.nearCanvas.height,
            nearCrop.x0,
            nearCrop.y0
          );
          if (found.length > 0) {
            dets = [...found, ...dets.filter((d) => found.every((f) => iou(d.box, f.box) < 0.3))];
          }
        }
      }

      const detectMs = Math.max(0, performance.now() - t0);
      this.lastDetectMs = detectMs;
      this.callbacks?.onFaceResult(dets, opts.lockEpoch, detectMs);

      if (lockBoxCopy && runHand && this.handLandmarker && this.workCanvas) {
        // Yield once so a preview frame can paint before running HandLandmarker
        this.fallbackTimer = setTimeout(() => {
          this.fallbackTimer = null;
          try {
            if (this.disposed || capturedEpoch !== this.epoch || !this.handLandmarker || !this.workCanvas) {
              return;
            }
            const hRes = this.handLandmarker.detectForVideo(this.workCanvas, this.monotonicHandTs(nowMs));
            const lmList = hRes.landmarks?.[0];
            const hand: Point2D[] | null =
              lmList && lmList.length >= 21 ? lmList.map((lm) => [lm.x * fw, lm.y * fh]) : null;
            this.callbacks?.onHandResult(hand, opts.lockEpoch);
          } finally {
            this.fallbackBusy = false;
          }
        }, 0);
      } else {
        this.fallbackBusy = false;
      }
    }, 0);

    return true;
  }

  private cleanupWorker(): void {
    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'dispose' } satisfies WorkerInMessage);
      } catch {
        // ignore post errors during teardown
      }
      try {
        this.worker.terminate();
      } catch {
        // ignore terminate errors
      }
      this.worker = null;
    }
    this.usingWorker = false;
    this.frameStartTimes.clear();
  }

  dispose(): void {
    this.disposed = true;
    this.invalidateStream();
    this.callbacks = null;
    this.cleanupWorker();
    try {
      this.videoFaceDetector?.close();
    } catch {
      // ignore close errors
    }
    try {
      this.imageFaceDetector?.close();
    } catch {
      // ignore close errors
    }
    try {
      this.handLandmarker?.close();
    } catch {
      // ignore close errors
    }
    this.videoFaceDetector = null;
    this.imageFaceDetector = null;
    this.handLandmarker = null;
    this.workCanvas = null;
    this.nearCanvas = null;
    this.initPromise = null;
  }
}
