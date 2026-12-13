import { FaceDetector, FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { area, Box, clamp, Detection, iou, Point2D } from './faceTrackMath';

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

export class MediaPipeTrackers {
  private videoFaceDetector: FaceDetector | null = null;
  private imageFaceDetector: FaceDetector | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private nearCanvas: HTMLCanvasElement | null = null;
  private initPromise: Promise<void> | null = null;
  private lastFaceTs = 0;
  private lastHandTs = 0;
  private disposed = false;

  status: TrackerLoadStatus = 'idle';
  faceModelVariant: 'full-range' | 'short-range' | null = null;
  handEnabled = false;
  errorMessage: string | null = null;
  handErrorMessage: string | null = null;

  async init(): Promise<void> {
    if (this.status === 'ready') return;
    if (this.initPromise) return this.initPromise;

    this.status = 'loading';
    this.errorMessage = null;
    this.handErrorMessage = null;

    this.initPromise = (async () => {
      try {
        installTfliteConsoleFilter();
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
    offsetX = 0,
    offsetY = 0
  ): Detection[] {
    const out: Detection[] = [];
    for (const det of raw) {
      const bb = det.boundingBox;
      if (!bb) continue;
      const box: Box = [
        clamp(bb.originX + offsetX, 0, w),
        clamp(bb.originY + offsetY, 0, h),
        clamp(bb.originX + bb.width + offsetX, 0, w),
        clamp(bb.originY + bb.height + offsetY, 0, h),
      ];
      if (area(box) > 16) {
        const conf = det.categories?.[0]?.score ?? 0.6;
        out.push({ box, conf });
      }
    }
    return out;
  }

  /**
   * Runs BlazeFace VIDEO detection on the raw video frame, plus a second-pass
   * IMAGE-mode crop detection (`near()`) around the locked box when missed or distant.
   */
  detectFaces(video: HTMLVideoElement, lockBox: Box | null, nowMs = performance.now()): Detection[] {
    if (!this.videoFaceDetector || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return [];
    }
    const fw = video.videoWidth;
    const fh = video.videoHeight;

    const fullRes = this.videoFaceDetector.detectForVideo(video, this.monotonicFaceTs(nowMs));
    let dets = MediaPipeTrackers.toDetections(fullRes.detections, fw, fh);

    if (lockBox && this.imageFaceDetector) {
      const bw = lockBox[2] - lockBox[0];
      const missed = !dets.some((d) => iou(lockBox, d.box) > 0.3);
      if (missed || bw * Math.min(1.0, 320 / fw) < 40) {
        dets = this.near(video, fw, fh, lockBox, dets);
      }
    }
    return dets;
  }

  /**
   * Second detection pass on an enlarged crop around the locked face using the separate IMAGE-mode detector,
   * matching FaceDetector.near() in face_track.py.
   */
  near(video: HTMLVideoElement, fw: number, fh: number, box: Box, dets: Detection[]): Detection[] {
    if (!this.imageFaceDetector) return dets;
    const side = Math.max(160.0, 5.0 * Math.max(box[2] - box[0], box[3] - box[1]));
    const cx = (box[0] + box[2]) / 2;
    const cy = (box[1] + box[3]) / 2;
    const x0 = Math.trunc(clamp(cx - side / 2, 0, Math.max(0, fw - side)));
    const y0 = Math.trunc(clamp(cy - side / 2, 0, Math.max(0, fh - side)));
    const cw = Math.max(1, Math.min(fw - x0, Math.trunc(side)));
    const ch = Math.max(1, Math.min(fh - y0, Math.trunc(side)));

    if (!this.nearCanvas) {
      this.nearCanvas = document.createElement('canvas');
    }
    if (this.nearCanvas.width !== cw || this.nearCanvas.height !== ch) {
      this.nearCanvas.width = cw;
      this.nearCanvas.height = ch;
    }
    const nCtx = this.nearCanvas.getContext('2d');
    if (!nCtx) return dets;
    nCtx.drawImage(video, x0, y0, cw, ch, 0, 0, cw, ch);

    const cropRes = this.imageFaceDetector.detect(this.nearCanvas);
    const found = MediaPipeTrackers.toDetections(cropRes.detections, fw, fh, x0, y0);
    return [...found, ...dets.filter((d) => found.every((f) => iou(d.box, f.box) < 0.3))];
  }

  /**
   * Detects one hand (21 landmarks) in video pixel coordinates (scaled from MediaPipe 0..1 normalized coords).
   * Should only be called while a subject lock is active.
   */
  detectHandPixels(video: HTMLVideoElement, nowMs = performance.now()): Point2D[] | null {
    if (!this.handLandmarker || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return null;
    }
    const fw = video.videoWidth;
    const fh = video.videoHeight;
    const res = this.handLandmarker.detectForVideo(video, this.monotonicHandTs(nowMs));
    const lmList = res.landmarks?.[0];
    if (!lmList || lmList.length < 21) return null;
    return lmList.map((lm) => [lm.x * fw, lm.y * fh]);
  }

  dispose(): void {
    this.disposed = true;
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
    this.nearCanvas = null;
    this.initPromise = null;
  }
}
