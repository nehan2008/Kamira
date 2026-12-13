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
  seq: number;
  epoch: number;
  lockEpoch: number;
  timestampMs: number;
  fw: number;
  fh: number;
  bitmap: ImageBitmap;
  lockBox: Box | null;
  runHand: boolean;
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
let handLandmarker: HandLandmarker | null = null;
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
  for (const det of raw) {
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
    const wasmBinaryUrl = `${msg.wasmUrl}/vision_wasm_module_internal.wasm`;

    const wasmMod = (await import(/* @vite-ignore */ wasmLoaderUrl)) as { default?: unknown };
    const moduleFactory = wasmMod.default ?? wasmMod;
    if (typeof moduleFactory !== 'function') {
      throw new Error('Worker MediaPipe WASM module factory unavailable');
    }

    const createFileset = (): WasmFileset => {
      workerSelf.ModuleFactory = moduleFactory;
      return { wasmLoaderPath: '', wasmBinaryPath: wasmBinaryUrl };
    };

    const createFacePair = async (modelAssetPath: string) => {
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
      const imageDet = await FaceDetector.createFromOptions(createFileset(), {
        baseOptions: { modelAssetPath, delegate: 'CPU' },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.6,
        minSuppressionThreshold: 0.3,
      });
      if (disposed) {
        videoDet.close();
        imageDet.close();
        return null;
      }
      return { videoDet, imageDet };
    };

    let variant: 'full-range' | 'short-range' = 'full-range';
    let pair: { videoDet: FaceDetector; imageDet: FaceDetector } | null = null;
    try {
      pair = await createFacePair(msg.primaryFaceModelUrl);
    } catch (primaryErr) {
      console.warn('Worker BlazeFace Full-Range failed, falling back to Short-Range:', primaryErr);
      variant = 'short-range';
      pair = await createFacePair(msg.fallbackFaceModelUrl);
    }
    if (!pair || disposed) return;
    videoFaceDetector = pair.videoDet;
    imageFaceDetector = pair.imageDet;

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

function handleFrame(msg: WorkerFrameMessage): void {
  const {
    seq,
    epoch,
    lockEpoch,
    timestampMs,
    fw,
    fh,
    bitmap,
    lockBox,
    runHand,
    cropBitmap,
    cropOffsetX = 0,
    cropOffsetY = 0,
    cropWidth,
    cropHeight,
  } = msg;

  try {
    if (disposed || !videoFaceDetector || bitmap.width <= 0 || bitmap.height <= 0) {
      return;
    }

    const scaleX = fw / bitmap.width;
    const scaleY = fh / bitmap.height;
    const faceRes = videoFaceDetector.detectForVideo(bitmap, monotonicFaceTs(timestampMs));
    let dets = toDetections(faceRes.detections, fw, fh, scaleX, scaleY, 0, 0);

    // Targeted second pass ONLY when the locked face was actually missed and a crop bitmap was provided
    if (lockBox && cropBitmap && imageFaceDetector && cropBitmap.width > 0 && cropBitmap.height > 0) {
      const matched = dets.some((d) => iou(lockBox, d.box) > 0.25);
      if (!matched) {
        const cw = cropWidth || cropBitmap.width;
        const ch = cropHeight || cropBitmap.height;
        const cropRes = imageFaceDetector.detect(cropBitmap);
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

    // Stream face tracking results immediately before running hand detection
    workerSelf.postMessage({
      type: 'face',
      seq,
      epoch,
      lockEpoch,
      dets,
    });

    if (lockBox && runHand && handLandmarker && !disposed) {
      const handRes = handLandmarker.detectForVideo(bitmap, monotonicHandTs(timestampMs));
      const lmList = handRes.landmarks?.[0];
      const hand: Point2D[] | null =
        lmList && lmList.length >= 21 ? lmList.map((lm) => [lm.x * fw, lm.y * fh]) : null;
      workerSelf.postMessage({
        type: 'hand',
        seq,
        epoch,
        lockEpoch,
        hand,
      });
    }
  } finally {
    bitmap.close();
    cropBitmap?.close();
    workerSelf.postMessage({ type: 'done', seq, epoch });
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
  handLandmarker = null;
  workerSelf.close();
}

workerSelf.onmessage = (ev: MessageEvent<WorkerInMessage>) => {
  const msg = ev.data;
  if (!msg) return;
  if (msg.type === 'init') {
    void handleInit(msg);
  } else if (msg.type === 'frame') {
    handleFrame(msg);
  } else if (msg.type === 'dispose') {
    handleDispose();
  }
};
