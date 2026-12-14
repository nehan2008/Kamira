import { FaceDetector, HandLandmarker, type WasmFileset } from '@mediapipe/tasks-vision';
import { area, Box, clamp, Detection, iou, Point2D } from './faceTrackMath';

export interface WorkerInitMessage {
  type: 'init';
  wasmUrl: string;
  primaryFaceModelUrl: string;
  fallbackFaceModelUrl: string;
  handModelUrl: string;
}

export interface WorkerFrameMessage {
  type: 'frame';
  task: 'face' | 'hand';
  seq: number;
  epoch: number;
  lockEpoch: number;
  timestampMs: number;
  fw: number;
  fh: number;
  bitmap: ImageBitmap;
  lockBox: Box | null;
  cropBitmap?: ImageBitmap;
  cropOffsetX?: number;
  cropOffsetY?: number;
  cropWidth?: number;
  cropHeight?: number;
}

export interface WorkerDisposeMessage {
  type: 'dispose';
}

export type WorkerInMessage = WorkerInitMessage | WorkerFrameMessage | WorkerDisposeMessage;

export type WorkerOutMessage =
  | {
      type: 'ready';
      variant: 'full-range' | 'short-range';
      handEnabled: boolean;
      handErrorMessage: string | null;
    }
  | {
      type: 'error';
      message: string;
    }
  | {
      type: 'face';
      seq: number;
      epoch: number;
      lockEpoch: number;
      dets: Detection[];
    }
  | {
      type: 'hand';
      seq: number;
      epoch: number;
      lockEpoch: number;
      hand: Point2D[] | null;
    }
  | {
      type: 'done';
      task: 'face' | 'hand';
      seq: number;
      epoch: number;
    };

interface WorkerGlobalLike {
  ModuleFactory?: unknown;
  onmessage: ((ev: MessageEvent<WorkerInMessage>) => void) | null;
  postMessage: (msg: WorkerOutMessage) => void;
  close: () => void;
}

const workerSelf = globalThis as unknown as WorkerGlobalLike;

const TFLITE_BENIGN_STDERR_RE =
  /^(?:INFO:\s*Created TensorFlow Lite XNNPACK delegate|WARNING:\s*(?:All log messages before absl::InitializeLog|Logging before InitGoogleLogging))/;

let consoleFilterInstalled = false;
function installWorkerTfliteFilter(): void {
  if (consoleFilterInstalled || typeof console === 'undefined' || typeof console.error !== 'function') return;
  consoleFilterInstalled = true;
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

let videoFaceDetector: FaceDetector | null = null;
let imageFaceDetector: FaceDetector | null = null;
let imageFaceDetectorPromise: Promise<FaceDetector | null> | null = null;
let handLandmarker: HandLandmarker | null = null;
let cachedModuleFactory: unknown = null;
let cachedWasmBinaryUrl = '';
let activeFaceModelUrl = '';
let disposed = false;
let lastFaceTs = 0;
let lastHandTs = 0;

function monotonicFaceTs(nowMs: number): number {
  const ts = Math.max(lastFaceTs + 0.05, nowMs);
  lastFaceTs = ts;
  return ts;
}

function monotonicHandTs(nowMs: number): number {
  const ts = Math.max(lastHandTs + 0.05, nowMs);
  lastHandTs = ts;
  return ts;
}

function createFileset(): WasmFileset {
  workerSelf.ModuleFactory = cachedModuleFactory;
  return { wasmLoaderPath: '', wasmBinaryPath: cachedWasmBinaryUrl };
}

async function ensureImageFaceDetector(): Promise<FaceDetector | null> {
  if (disposed || !activeFaceModelUrl || !cachedModuleFactory) return null;
  if (imageFaceDetector) return imageFaceDetector;
  if (imageFaceDetectorPromise) return imageFaceDetectorPromise;

  imageFaceDetectorPromise = (async () => {
    try {
      const det = await FaceDetector.createFromOptions(createFileset(), {
        baseOptions: { modelAssetPath: activeFaceModelUrl, delegate: 'CPU' },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.6,
        minSuppressionThreshold: 0.3,
      });
      if (disposed) {
        det.close();
        return null;
      }
      imageFaceDetector = det;
      return det;
    } catch {
      imageFaceDetectorPromise = null;
      return null;
    }
  })();

  return imageFaceDetectorPromise;
}

function toDetections(
  raw: ReturnType<FaceDetector['detectForVideo']>['detections'],
  fw: number,
  fh: number,
  scaleX: number,
  scaleY: number,
  offsetX = 0,
  offsetY = 0
): Detection[] {
  const out: Detection[] = [];
  for (let i = 0; i < raw.length; i++) {
    const det = raw[i];
    const bb = det.boundingBox;
    if (!bb) continue;
    const box: Box = [
      clamp(bb.originX * scaleX + offsetX, 0, fw),
      clamp(bb.originY * scaleY + offsetY, 0, fh),
      clamp((bb.originX + bb.width) * scaleX + offsetX, 0, fw),
      clamp((bb.originY + bb.height) * scaleY + offsetY, 0, fh),
    ];
    if (area(box) > 16) {
      out.push({ box, conf: det.categories?.[0]?.score ?? 0.6 });
    }
  }
  return out;
}

async function handleInit(msg: WorkerInitMessage): Promise<void> {
  try {
    installWorkerTfliteFilter();
    const wasmLoaderUrl = `${msg.wasmUrl}/vision_wasm_module_internal.js`;
    cachedWasmBinaryUrl = `${msg.wasmUrl}/vision_wasm_module_internal.wasm`;

    const wasmMod = (await import(/* @vite-ignore */ wasmLoaderUrl)) as { default?: unknown };
    const moduleFactory = wasmMod.default ?? wasmMod;
    if (typeof moduleFactory !== 'function') {
      throw new Error('Worker MediaPipe WASM module factory unavailable');
    }
    cachedModuleFactory = moduleFactory;

    const createVideoFaceDetector = async (modelAssetPath: string) => {
      const videoDet = await FaceDetector.createFromOptions(createFileset(), {
        baseOptions: { modelAssetPath, delegate: 'CPU' },
        runningMode: 'VIDEO',
        minDetectionConfidence: 0.6,
        minSuppressionThreshold: 0.3,
      });
      if (disposed) {
        videoDet.close();
        return null;
      }
      return videoDet;
    };

    let variant: 'full-range' | 'short-range' = 'full-range';
    let videoDet: FaceDetector | null = null;
    try {
      activeFaceModelUrl = msg.primaryFaceModelUrl;
      videoDet = await createVideoFaceDetector(msg.primaryFaceModelUrl);
    } catch (primaryErr) {
      console.warn('Worker BlazeFace Full-Range failed, falling back to Short-Range:', primaryErr);
      variant = 'short-range';
      activeFaceModelUrl = msg.fallbackFaceModelUrl;
      videoDet = await createVideoFaceDetector(msg.fallbackFaceModelUrl);
    }
    if (!videoDet || disposed) return;
    videoFaceDetector = videoDet;

    let handEnabled = false;
    let handErrorMessage: string | null = null;
    try {
      const hl = await HandLandmarker.createFromOptions(createFileset(), {
        baseOptions: { modelAssetPath: msg.handModelUrl, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      if (disposed) {
        hl.close();
        return;
      }
      handLandmarker = hl;
      handEnabled = true;
    } catch (handErr) {
      handEnabled = false;
      handErrorMessage =
        handErr instanceof Error
          ? `Hand pinch model failed to load: ${handErr.message}`
          : 'Hand pinch model failed to load';
    }

    workerSelf.postMessage({
      type: 'ready',
      variant,
      handEnabled,
      handErrorMessage,
    });
  } catch (err) {
    workerSelf.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : 'Worker face tracking failed to initialize',
    });
  }
}

async function handleFrame(msg: WorkerFrameMessage): Promise<void> {
  const {
    task,
    seq,
    epoch,
    lockEpoch,
    timestampMs,
    fw,
    fh,
    bitmap,
    lockBox,
    cropBitmap,
    cropOffsetX = 0,
    cropOffsetY = 0,
    cropWidth,
    cropHeight,
  } = msg;

  try {
    if (disposed || bitmap.width <= 0 || bitmap.height <= 0) {
      return;
    }

    if (task === 'hand') {
      if (!handLandmarker || !lockBox) return;
      const handRes = handLandmarker.detectForVideo(bitmap, monotonicHandTs(timestampMs));
      const lmList = handRes.landmarks?.[0];
      let hand: Point2D[] | null = null;
      if (lmList && lmList.length >= 21) {
        hand = new Array<Point2D>(21);
        for (let i = 0; i < 21; i++) {
          hand[i] = [lmList[i].x * fw, lmList[i].y * fh];
        }
      }
      workerSelf.postMessage({
        type: 'hand',
        seq,
        epoch,
        lockEpoch,
        hand,
      });
      return;
    }

    if (!videoFaceDetector) return;
    const scaleX = fw / bitmap.width;
    const scaleY = fh / bitmap.height;
    const faceRes = videoFaceDetector.detectForVideo(bitmap, monotonicFaceTs(timestampMs));
    let dets = toDetections(faceRes.detections, fw, fh, scaleX, scaleY, 0, 0);

    // Targeted second pass ONLY when the locked face was missed and a crop bitmap was provided
    if (lockBox && cropBitmap && cropBitmap.width > 0 && cropBitmap.height > 0) {
      const matched = dets.some((d) => iou(lockBox, d.box) > 0.25);
      if (!matched) {
        const imgDet = await ensureImageFaceDetector();
        if (imgDet && !disposed) {
          const cw = cropWidth || cropBitmap.width;
          const ch = cropHeight || cropBitmap.height;
          const cropRes = imgDet.detect(cropBitmap);
          const found = toDetections(
            cropRes.detections,
            fw,
            fh,
            cw / cropBitmap.width,
            ch / cropBitmap.height,
            cropOffsetX,
            cropOffsetY
          );
          if (found.length > 0) {
            dets = [...found, ...dets.filter((d) => found.every((f) => iou(d.box, f.box) < 0.3))];
          }
        }
      }
    }

    workerSelf.postMessage({
      type: 'face',
      seq,
      epoch,
      lockEpoch,
      dets,
    });
  } finally {
    bitmap.close();
    cropBitmap?.close();
    workerSelf.postMessage({ type: 'done', task, seq, epoch });
  }
}

function handleDispose(): void {
  disposed = true;
  try {
    videoFaceDetector?.close();
  } catch {
    // ignore close errors
  }
  try {
    imageFaceDetector?.close();
  } catch {
    // ignore close errors
  }
  try {
    handLandmarker?.close();
  } catch {
    // ignore close errors
  }
  videoFaceDetector = null;
  imageFaceDetector = null;
  imageFaceDetectorPromise = null;
  handLandmarker = null;
  workerSelf.close();
}

workerSelf.onmessage = (ev: MessageEvent<WorkerInMessage>) => {
  const msg = ev.data;
  if (!msg) return;
  if (msg.type === 'init') {
    void handleInit(msg);
  } else if (msg.type === 'frame') {
    void handleFrame(msg);
  } else if (msg.type === 'dispose') {
    handleDispose();
  }
};
