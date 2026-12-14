import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';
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
  missedFrames?: number;
  handActive: boolean;
  nowMs?: number;
}

// BlazeFace native input is 192x192 / 128x128; 320px max dim cuts copy & CPU preprocessing ~49% vs 448px
const TARGET_FACE_MAX_DIM = 320;
// HandLandmarker palm detector input is 192x192; 256px max dim is 3x lighter than 448px
const TARGET_HAND_MAX_DIM = 256;
const FACE_MIN_INTERVAL_MS = 32;
const HAND_ACTIVE_INTERVAL_MS = 85;
const HAND_IDLE_INTERVAL_MS = 360;
const NEAR_RETRY_INTERVAL_MS = 380;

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
  // Worker-mode state (face and hand tasks tracked independently, never queued)
  private worker: Worker | null = null;
  private usingWorker = false;
  private pendingFaceCapture = false;
  private pendingHandCapture = false;
  private inFlightFaceSeq = 0;
  private completedFaceSeq = 0;
  private inFlightHandSeq = 0;
  private completedHandSeq = 0;
  private seqCounter = 0;
  private epoch = 1;
  private faceStartTimes = new Map<number, number>();

  // Main-thread async fallback state (FaceDetector ONLY — never blocks main thread with HandLandmarker)
  private videoFaceDetector: FaceDetector | null = null;
  private imageFaceDetector: FaceDetector | null = null;
  private visionFileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;
  private activeFaceModelUrl = '';
  private workCanvas: HTMLCanvasElement | null = null;
  private nearCanvas: HTMLCanvasElement | null = null;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private fallbackBusy = false;
  private lastFaceTs = 0;

  private initPromise: Promise<void> | null = null;
  private disposed = false;
  private callbacks: TrackingCallbacks | null = null;
  private lastFaceSubmitAt = 0;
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

  get isWorkerActive(): boolean {
    return this.usingWorker;
  }

  get isFaceBusy(): boolean {
    if (this.usingWorker) {
      return (
        this.pendingFaceCapture ||
        this.inFlightFaceSeq > this.completedFaceSeq ||
        this.pendingHandCapture ||
        this.inFlightHandSeq > this.completedHandSeq
      );
    }
    return this.fallbackBusy;
  }

  get isBusy(): boolean {
    return this.isFaceBusy;
  }

  invalidateStream(): void {
    this.epoch += 1;
    this.pendingFaceCapture = false;
    this.pendingHandCapture = false;
    this.lastFaceSubmitAt = 0;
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
          if (msg.task === 'hand') {
            this.completedHandSeq = Math.max(this.completedHandSeq, msg.seq);
          } else {
            this.completedFaceSeq = Math.max(this.completedFaceSeq, msg.seq);
            this.faceStartTimes.delete(msg.seq);
          }
          return;
        }

        if (this.disposed || msg.epoch !== this.epoch) {
          return;
        }

        if (msg.type === 'face') {
          const startedAt = this.faceStartTimes.get(msg.seq);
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
    this.visionFileset = vision;

    let activeFaceModelUrl = FACE_MODEL_PRIMARY_URL;
    let variant: 'full-range' | 'short-range' = 'full-range';

    const createVideoDet = async (modelAssetPath: string) =>
      FaceDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath },
        runningMode: 'VIDEO',
        minDetectionConfidence: 0.6,
        minSuppressionThreshold: 0.3,
      });

    try {
      const det = await createVideoDet(activeFaceModelUrl);
      if (this.disposed) {
        det.close();
        return;
      }
      this.videoFaceDetector = det;
    } catch (primaryErr) {
      console.warn('BlazeFace Full-Range failed, falling back to Short-Range:', primaryErr);
      activeFaceModelUrl = FACE_MODEL_FALLBACK_URL;
      variant = 'short-range';
      const fallbackDet = await createVideoDet(activeFaceModelUrl);
      if (this.disposed) {
        fallbackDet.close();
        return;
      }
      this.videoFaceDetector = fallbackDet;
    }

    this.activeFaceModelUrl = activeFaceModelUrl;
    this.faceModelVariant = variant;
    // Never run heavy HandLandmarker synchronously on main thread fallback so preview stays >=30fps
    this.handEnabled = false;
    this.handErrorMessage = null;
  }

  private monotonicFaceTs(nowMs: number): number {
    const ts = Math.max(this.lastFaceTs + 0.05, nowMs);
    this.lastFaceTs = ts;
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
    for (let i = 0; i < raw.length; i++) {
      const det = raw[i];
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
   * Non-blocking latest-frame-wins scheduler.
   * Face detection and HandLandmarker run as decoupled worker turns so hand detection
   * never blocks face tracking or drops the live preview framerate.
   */
  submitFrame(video: HTMLVideoElement, opts: SubmitFrameOptions): boolean {
    if (this.disposed || this.status !== 'ready') {
      return false;
    }
    if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return false;
    }

    const nowMs = opts.nowMs ?? performance.now();
    const fw = video.videoWidth;
    const fh = video.videoHeight;

    // Wait if worker or fallback already has a job in flight (drop outdated frames cleanly)
    if (this.isBusy) {
      return false;
    }

    const faceDue = nowMs - this.lastFaceSubmitAt >= FACE_MIN_INTERVAL_MS;
    const handInterval = opts.handActive ? HAND_ACTIVE_INTERVAL_MS : HAND_IDLE_INTERVAL_MS;
    const handDue =
      this.usingWorker &&
      this.handEnabled &&
      opts.lockBox !== null &&
      nowMs - this.lastHandSubmitAt >= handInterval;

    // Alternate: give FaceDetector priority when due; run HandLandmarker in between face frames
    if (!faceDue && handDue && this.worker) {
      this.lastHandSubmitAt = nowMs;
      const maxDim = Math.max(fw, fh);
      const scale = maxDim > TARGET_HAND_MAX_DIM ? TARGET_HAND_MAX_DIM / maxDim : 1;
      const hw = Math.max(64, Math.round(fw * scale));
      const hh = Math.max(64, Math.round(fh * scale));
      return this.submitHandToWorker(video, fw, fh, hw, hh, opts, nowMs);
    }

    if (!faceDue) {
      return false;
    }
    this.lastFaceSubmitAt = nowMs;

    // Trigger targeted crop recovery ONLY after >= 2 consecutive misses (never on 1-frame jitter)
    const missedCount = opts.missedFrames ?? (opts.lastLockMissed ? 2 : 0);
    let nearCrop: { x0: number; y0: number; cw: number; ch: number } | null = null;
    if (opts.lockBox !== null && missedCount >= 2 && nowMs - this.lastNearAt >= NEAR_RETRY_INTERVAL_MS) {
      const candidate = computeNearCropRect(fw, fh, opts.lockBox);
      if (candidate.cw < fw * 0.9 || candidate.ch < fh * 0.9) {
        nearCrop = candidate;
        this.lastNearAt = nowMs;
      }
    }

    const maxDim = Math.max(fw, fh);
    const scale = maxDim > TARGET_FACE_MAX_DIM ? TARGET_FACE_MAX_DIM / maxDim : 1;
    const tw = Math.max(64, Math.round(fw * scale));
    const th = Math.max(64, Math.round(fh * scale));

    if (this.usingWorker && this.worker) {
      return this.submitFaceToWorker(video, fw, fh, tw, th, opts, nearCrop, nowMs);
    }
    return this.submitToMainThreadFallback(video, fw, fh, tw, th, opts, nearCrop, nowMs);
  }

  private submitFaceToWorker(
    video: HTMLVideoElement,
    fw: number,
    fh: number,
    tw: number,
    th: number,
    opts: SubmitFrameOptions,
    nearCrop: { x0: number; y0: number; cw: number; ch: number } | null,
    nowMs: number
  ): boolean {
    const worker = this.worker;
    if (!worker) return false;

    const capturedEpoch = this.epoch;
    this.pendingFaceCapture = true;

    const captureFull = createImageBitmap(video, 0, 0, fw, fh, {
      resizeWidth: tw,
      resizeHeight: th,
      resizeQuality: 'low',
    }).catch(() => createImageBitmap(video));

    const captureCrop = nearCrop
      ? createImageBitmap(video, nearCrop.x0, nearCrop.y0, nearCrop.cw, nearCrop.ch, {
          resizeWidth: Math.min(nearCrop.cw, 256),
          resizeHeight: Math.min(nearCrop.ch, 256),
          resizeQuality: 'low',
        }).catch(() => undefined)
      : Promise.resolve(undefined);

    void Promise.all([captureFull, captureCrop])
      .then(([bitmap, cropBitmap]) => {
        this.pendingFaceCapture = false;
        if (this.disposed || !this.worker || capturedEpoch !== this.epoch) {
          bitmap.close();
          cropBitmap?.close();
          return;
        }

        const seq = ++this.seqCounter;
        this.inFlightFaceSeq = seq;
        this.faceStartTimes.set(seq, performance.now());

        const lockBoxCopy: Box | null = opts.lockBox
          ? [opts.lockBox[0], opts.lockBox[1], opts.lockBox[2], opts.lockBox[3]]
          : null;

        const msg: WorkerInMessage = {
          type: 'frame',
          task: 'face',
          seq,
          epoch: capturedEpoch,
          lockEpoch: opts.lockEpoch,
          timestampMs: nowMs,
          fw,
          fh,
          bitmap,
          lockBox: lockBoxCopy,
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
        this.pendingFaceCapture = false;
      });

    return true;
  }

  private submitHandToWorker(
    video: HTMLVideoElement,
    fw: number,
    fh: number,
    hw: number,
    hh: number,
    opts: SubmitFrameOptions,
    nowMs: number
  ): boolean {
    const worker = this.worker;
    if (!worker || !opts.lockBox) return false;

    const capturedEpoch = this.epoch;
    this.pendingHandCapture = true;

    void createImageBitmap(video, 0, 0, fw, fh, {
      resizeWidth: hw,
      resizeHeight: hh,
      resizeQuality: 'low',
    })
      .then((bitmap) => {
        this.pendingHandCapture = false;
        if (this.disposed || !this.worker || capturedEpoch !== this.epoch) {
          bitmap.close();
          return;
        }

        const seq = ++this.seqCounter;
        this.inFlightHandSeq = seq;

        const msg: WorkerInMessage = {
          type: 'frame',
          task: 'hand',
          seq,
          epoch: capturedEpoch,
          lockEpoch: opts.lockEpoch,
          timestampMs: nowMs,
          fw,
          fh,
          bitmap,
          lockBox: opts.lockBox ? [opts.lockBox[0], opts.lockBox[1], opts.lockBox[2], opts.lockBox[3]] : null,
        };
        this.worker.postMessage(msg, [bitmap]);
      })
      .catch(() => {
        this.pendingHandCapture = false;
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
    if (nearCrop && this.visionFileset) {
      if (!this.nearCanvas) this.nearCanvas = document.createElement('canvas');
      const cw = Math.min(nearCrop.cw, 256);
      const ch = Math.min(nearCrop.ch, 256);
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

    this.fallbackTimer = setTimeout(async () => {
      this.fallbackTimer = null;
      try {
        if (this.disposed || capturedEpoch !== this.epoch || !this.videoFaceDetector || !this.workCanvas) {
          return;
        }

        const t0 = performance.now();
        const faceRes = this.videoFaceDetector.detectForVideo(this.workCanvas, this.monotonicFaceTs(nowMs));
        let dets = MediaPipeTrackers.toDetections(faceRes.detections, fw, fh, fw / tw, fh / th, 0, 0);

        if (lockBoxCopy && cropReady && this.nearCanvas && nearCrop) {
          const matched = dets.some((d) => iou(lockBoxCopy, d.box) > 0.25);
          if (!matched) {
            if (!this.imageFaceDetector && this.visionFileset && this.activeFaceModelUrl) {
              this.imageFaceDetector = await FaceDetector.createFromOptions(this.visionFileset, {
                baseOptions: { modelAssetPath: this.activeFaceModelUrl },
                runningMode: 'IMAGE',
                minDetectionConfidence: 0.6,
                minSuppressionThreshold: 0.3,
              });
            }
            if (this.imageFaceDetector && !this.disposed) {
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
        }

        const detectMs = Math.max(0, performance.now() - t0);
        this.lastDetectMs = detectMs;
        this.callbacks?.onFaceResult(dets, opts.lockEpoch, detectMs);
      } finally {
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
    this.faceStartTimes.clear();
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
    this.videoFaceDetector = null;
    this.imageFaceDetector = null;
    this.visionFileset = null;
    this.workCanvas = null;
    this.nearCanvas = null;
    this.initPromise = null;
  }
}
