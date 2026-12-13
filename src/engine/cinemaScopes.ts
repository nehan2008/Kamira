import { CinemaVideoState } from '../types/camera';

let scopeOverlayCanvas: HTMLCanvasElement | null = null;
let scopeOverlayImg: ImageData | null = null;

/**
 * Renders Blackmagic Camera–inspired viewfinder-only Focus Peaking & Exposure Zebras.
 * Never alters the underlying captured frame or recorded video stream.
 */
export function renderFocusPeakingAndZebras(
  outCtx: CanvasRenderingContext2D,
  workCanvas: HTMLCanvasElement,
  outW: number,
  outH: number,
  now: number,
  cinema: CinemaVideoState
) {
  if (!cinema.focusPeaking && !cinema.zebras) return;
  const w = workCanvas.width;
  const h = workCanvas.height;
  if (w < 16 || h < 16) return;
  const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!wCtx) return;

  const src = wCtx.getImageData(0, 0, w, h).data;

  if (!scopeOverlayCanvas) scopeOverlayCanvas = document.createElement('canvas');
  if (scopeOverlayCanvas.width !== w || scopeOverlayCanvas.height !== h) {
    scopeOverlayCanvas.width = w;
    scopeOverlayCanvas.height = h;
    scopeOverlayImg = null;
  }
  const sCtx = scopeOverlayCanvas.getContext('2d');
  if (!sCtx) return;
  if (!scopeOverlayImg || scopeOverlayImg.width !== w || scopeOverlayImg.height !== h) {
    scopeOverlayImg = sCtx.createImageData(w, h);
  }
  const dst = scopeOverlayImg.data;
  dst.fill(0);

  const zebraCutoff = (cinema.zebraThreshold / 100) * 255;
  const zebraPhase = Math.floor(now / 90);

  let pr = 250;
  let pg = 204;
  let pb = 21;
  if (cinema.peakingColor === 'green') {
    pr = 34;
    pg = 197;
    pb = 94;
  } else if (cinema.peakingColor === 'cyan') {
    pr = 6;
    pg = 182;
    pb = 212;
  } else if (cinema.peakingColor === 'red') {
    pr = 239;
    pg = 68;
    pb = 68;
  }

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = (row + x) * 4;
      const lum = 0.299 * src[idx] + 0.587 * src[idx + 1] + 0.114 * src[idx + 2];

      if (cinema.zebras && lum >= zebraCutoff) {
        if (((x + y + zebraPhase) & 7) < 3) {
          dst[idx] = 255;
          dst[idx + 1] = 255;
          dst[idx + 2] = 255;
          dst[idx + 3] = 200;
          continue;
        }
      }

      if (cinema.focusPeaking) {
        const idxL = idx - 4;
        const idxR = idx + 4;
        const idxU = idx - w * 4;
        const idxD = idx + w * 4;
        const lumL = 0.299 * src[idxL] + 0.587 * src[idxL + 1] + 0.114 * src[idxL + 2];
        const lumR = 0.299 * src[idxR] + 0.587 * src[idxR + 1] + 0.114 * src[idxR + 2];
        const lumU = 0.299 * src[idxU] + 0.587 * src[idxU + 1] + 0.114 * src[idxU + 2];
        const lumD = 0.299 * src[idxD] + 0.587 * src[idxD + 1] + 0.114 * src[idxD + 2];
        const grad = Math.abs(lumR - lumL) + Math.abs(lumD - lumU);
        if (grad > 58) {
          dst[idx] = pr;
          dst[idx + 1] = pg;
          dst[idx + 2] = pb;
          dst[idx + 3] = Math.min(235, Math.round((grad - 52) * 3.1));
        }
      }
    }
  }

  sCtx.putImageData(scopeOverlayImg, 0, 0);
  outCtx.save();
  outCtx.drawImage(scopeOverlayCanvas, 0, 0, outW, outH);
  outCtx.restore();
}

const histR = new Uint32Array(32);
const histG = new Uint32Array(32);
const histB = new Uint32Array(32);
const histL = new Uint32Array(32);

/**
 * Draws a real-time RGB + Luminance histogram onto a compact Blackmagic-style scope canvas.
 */
export function drawLiveHistogram(
  histCanvas: HTMLCanvasElement,
  workCanvas: HTMLCanvasElement
) {
  const ctx = histCanvas.getContext('2d');
  const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || !wCtx) return;

  const ww = workCanvas.width;
  const wh = workCanvas.height;
  if (ww < 8 || wh < 8) return;

  const data = wCtx.getImageData(0, 0, ww, wh).data;
  histR.fill(0);
  histG.fill(0);
  histB.fill(0);
  histL.fill(0);

  const step = Math.max(1, Math.floor((ww * wh) / 2800));
  for (let p = 0; p < ww * wh; p += step) {
    const i = p * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const l = Math.min(255, Math.round(0.299 * r + 0.587 * g + 0.114 * b));
    histR[r >> 3]++;
    histG[g >> 3]++;
    histB[b >> 3]++;
    histL[l >> 3]++;
  }

  let peak = 1;
  for (let k = 1; k < 31; k++) {
    if (histL[k] > peak) peak = histL[k];
    if (histR[k] > peak) peak = histR[k];
    if (histG[k] > peak) peak = histG[k];
    if (histB[k] > peak) peak = histB[k];
  }
  peak = Math.max(peak, Math.max(histL[0], histL[31]) * 0.6);

  const cw = histCanvas.width;
  const ch = histCanvas.height;
  ctx.clearRect(0, 0, cw, ch);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 0, cw, ch);

  const drawTrace = (bins: Uint32Array, fillStyle: string, strokeStyle: string) => {
    ctx.beginPath();
    ctx.moveTo(0, ch);
    for (let k = 0; k < 32; k++) {
      const x = (k / 31) * cw;
      const norm = Math.min(1, bins[k] / peak);
      const y = ch - norm * (ch - 4) - 1;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(cw, ch);
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = 1;
    ctx.stroke();
  };

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  drawTrace(histR, 'rgba(239, 68, 68, 0.28)', 'rgba(239, 68, 68, 0.72)');
  drawTrace(histG, 'rgba(34, 197, 94, 0.25)', 'rgba(34, 197, 94, 0.7)');
  drawTrace(histB, 'rgba(59, 130, 246, 0.28)', 'rgba(59, 130, 246, 0.75)');
  drawTrace(histL, 'rgba(255, 255, 255, 0.22)', 'rgba(255, 255, 255, 0.85)');
  ctx.restore();
}

/**
 * Interactive Horizontal Panorama Stitcher:
 * - Captures full-height slices with seam-overlap alignment via column-signature SAD
 * - Feather-blends seams smoothly onto a wide panoramic canvas
 */
export class PanoramaStitcher {
  active = false;
  sliceH = 0;
  frameW = 0;
  stitchedW = 0;
  maxW = 2800;
  slices = 0;

  private canvas: HTMLCanvasElement | null = null;
  private prevColSig: Float32Array | null = null;
  private curColSig: Float32Array | null = null;
  private tempCanvas: HTMLCanvasElement | null = null;

  start(frameW: number, frameH: number) {
    this.active = true;
    this.frameW = Math.max(120, Math.round(frameW));
    this.sliceH = Math.max(160, Math.round(frameH));
    this.maxW = Math.min(3400, this.frameW * 6);
    this.stitchedW = 0;
    this.slices = 0;

    if (!this.canvas) this.canvas = document.createElement('canvas');
    this.canvas.width = this.maxW;
    this.canvas.height = this.sliceH;
    const ctx = this.canvas.getContext('2d', { alpha: false });
    ctx?.fillRect(0, 0, this.maxW, this.sliceH);

    if (!this.tempCanvas) this.tempCanvas = document.createElement('canvas');
    this.tempCanvas.width = this.frameW;
    this.tempCanvas.height = this.sliceH;

    this.prevColSig = new Float32Array(this.frameW);
    this.curColSig = new Float32Array(this.frameW);
  }

  private computeColSig(data: Uint8ClampedArray, w: number, h: number, outSig: Float32Array) {
    const yStart = Math.floor(h * 0.25);
    const yEnd = Math.floor(h * 0.75);
    const rows = Math.max(1, yEnd - yStart);
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = yStart; y < yEnd; y += 2) {
        const i = (y * w + x) * 4;
        acc += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      }
      outSig[x] = acc / (rows * 0.5);
    }
  }

  /**
   * Estimates horizontal shift vs previous keyframe and appends a feathered vertical slice
   * when camera has panned significantly (or when forceCapture is true).
   */
  processFrame(frameSource: HTMLCanvasElement, forceCapture = false): {
    stitched: boolean;
    estimatedShiftPx: number;
    progressPct: number;
  } {
    if (!this.active || !this.canvas || !this.tempCanvas || !this.prevColSig || !this.curColSig) {
      return { stitched: false, estimatedShiftPx: 0, progressPct: 0 };
    }
    const tCtx = this.tempCanvas.getContext('2d', { willReadFrequently: true });
    const pCtx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!tCtx || !pCtx) return { stitched: false, estimatedShiftPx: 0, progressPct: 0 };

    const w = this.frameW;
    const h = this.sliceH;
    tCtx.drawImage(frameSource, 0, 0, w, h);
    const frameImg = tCtx.getImageData(0, 0, w, h);

    if (this.slices === 0) {
      pCtx.putImageData(frameImg, 0, 0);
      this.stitchedW = w;
      this.slices = 1;
      this.computeColSig(frameImg.data, w, h, this.prevColSig);
      return {
        stitched: true,
        estimatedShiftPx: 0,
        progressPct: Math.min(100, (this.stitchedW / this.maxW) * 100),
      };
    }

    this.computeColSig(frameImg.data, w, h, this.curColSig);

    // Search horizontal pan shift s (moving right means cur[x] matches prev[x + s])
    const minShift = 10;
    const maxShift = Math.min(Math.floor(w * 0.68), this.maxW - this.stitchedW);
    if (maxShift <= minShift) {
      return {
        stitched: false,
        estimatedShiftPx: 0,
        progressPct: Math.min(100, (this.stitchedW / this.maxW) * 100),
      };
    }

    let bestShift = Math.round(w * 0.22);
    let bestErr = Infinity;
    for (let s = minShift; s <= maxShift; s += 2) {
      const overlap = w - s;
      if (overlap < 24) break;
      let err = 0;
      for (let x = 0; x < overlap; x += 2) {
        err += Math.abs(this.prevColSig[x + s] - this.curColSig[x]);
      }
      const meanErr = err / Math.max(1, overlap * 0.5);
      if (meanErr < bestErr) {
        bestErr = meanErr;
        bestShift = s;
      }
    }

    const triggerShift = Math.max(24, Math.round(w * 0.2));
    const shouldAppend = forceCapture || (bestShift >= triggerShift && bestErr < 34);
    if (!shouldAppend) {
      return {
        stitched: false,
        estimatedShiftPx: bestShift,
        progressPct: Math.min(100, (this.stitchedW / this.maxW) * 100),
      };
    }

    const advance = Math.min(
      this.maxW - this.stitchedW,
      Math.max(minShift, forceCapture && bestShift < triggerShift ? Math.round(w * 0.24) : bestShift)
    );
    if (advance <= 4) {
      return {
        stitched: false,
        estimatedShiftPx: bestShift,
        progressPct: Math.min(100, (this.stitchedW / this.maxW) * 100),
      };
    }

    // Feather blend overlap region smoothly into the growing panorama
    const dstStartX = this.stitchedW - (w - advance);
    const blendSpan = Math.min(48, Math.max(16, Math.floor((w - advance) * 0.35)));
    const blendStartCol = Math.max(0, w - advance - blendSpan);

    const existingImg = pCtx.getImageData(dstStartX, 0, w, h);
    const ex = existingImg.data;
    const nw = frameImg.data;

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = blendStartCol; x < w; x++) {
        const i = (row + x) * 4;
        if (x < w - advance) {
          const alpha = (x - blendStartCol) / Math.max(1, w - advance - blendStartCol);
          ex[i] = ex[i] * (1 - alpha) + nw[i] * alpha;
          ex[i + 1] = ex[i + 1] * (1 - alpha) + nw[i + 1] * alpha;
          ex[i + 2] = ex[i + 2] * (1 - alpha) + nw[i + 2] * alpha;
        } else {
          ex[i] = nw[i];
          ex[i + 1] = nw[i + 1];
          ex[i + 2] = nw[i + 2];
        }
        ex[i + 3] = 255;
      }
    }

    pCtx.putImageData(existingImg, dstStartX, 0);
    this.stitchedW = Math.min(this.maxW, this.stitchedW + advance);
    this.slices++;
    this.prevColSig.set(this.curColSig);

    return {
      stitched: true,
      estimatedShiftPx: advance,
      progressPct: Math.min(100, (this.stitchedW / this.maxW) * 100),
    };
  }

  getPreviewCanvas(): { canvas: HTMLCanvasElement; width: number; height: number } | null {
    if (!this.canvas || this.stitchedW <= 0) return null;
    return { canvas: this.canvas, width: this.stitchedW, height: this.sliceH };
  }

  exportCroppedCanvas(): HTMLCanvasElement | null {
    if (!this.canvas || this.stitchedW <= 0 || this.sliceH <= 0) return null;
    const out = document.createElement('canvas');
    out.width = this.stitchedW;
    out.height = this.sliceH;
    const ctx = out.getContext('2d', { alpha: false });
    ctx?.drawImage(this.canvas, 0, 0, this.stitchedW, this.sliceH, 0, 0, this.stitchedW, this.sliceH);
    return out;
  }

  reset() {
    this.active = false;
    this.stitchedW = 0;
    this.slices = 0;
    this.prevColSig = null;
    this.curColSig = null;
  }
}
