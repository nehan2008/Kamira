import {
  ColorState,
  DetailState,
  FxState,
  HSL_BANDS,
  LightState,
  ProState,
  RetroShiftProfile,
} from '../types/camera';

const floatScratchPool = new Map<number, Float32Array>();
const uint8ScratchPool = new Map<number, Uint8ClampedArray>();

export function getFloat32Scratch(slot: number, len: number): Float32Array {
  let buf = floatScratchPool.get(slot);
  if (!buf || buf.length < len) {
    buf = new Float32Array(len);
    floatScratchPool.set(slot, buf);
  }
  return buf;
}

export function getUint8Scratch(slot: number, len: number): Uint8ClampedArray {
  let buf = uint8ScratchPool.get(slot);
  if (!buf || buf.length < len) {
    buf = new Uint8ClampedArray(len);
    uint8ScratchPool.set(slot, buf);
  }
  return buf;
}

export function computeSeparableBoxBlur(
  srcArr: Float32Array,
  w: number,
  h: number,
  radius: number,
  outBuf?: Float32Array
): Float32Array {
  const total = w * h;
  const r = Math.max(1, Math.min(28, Math.round(radius)));
  const temp = getFloat32Scratch(0, total);
  const out = outBuf && outBuf.length >= total ? outBuf : new Float32Array(total);
  const win = r * 2 + 1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = srcArr[row] * (r + 1);
    for (let k = 1; k <= r; k++) sum += srcArr[row + Math.min(w - 1, k)];
    for (let x = 0; x < w; x++) {
      temp[row + x] = sum / win;
      const addIdx = Math.min(w - 1, x + r + 1);
      const subIdx = Math.max(0, x - r);
      sum += srcArr[row + addIdx] - srcArr[row + subIdx];
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = temp[x] * (r + 1);
    for (let k = 1; k <= r; k++) sum += temp[Math.min(h - 1, k) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / win;
      const addIdx = Math.min(h - 1, y + r + 1) * w + x;
      const subIdx = Math.max(0, y - r) * w + x;
      sum += temp[addIdx] - temp[subIdx];
    }
  }
  return out;
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) * 0.5;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function hueToRgb(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

export function hslToRgb(hDeg: number, s: number, l: number): [number, number, number] {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  if (s <= 0.0001) {
    const v = l * 255;
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    hueToRgb(p, q, h + 1 / 3) * 255,
    hueToRgb(p, q, h) * 255,
    hueToRgb(p, q, h - 1 / 3) * 255,
  ];
}

export function applyPhotographicStyle(r: number, g: number, b: number, style: string): [number, number, number] {
  if (style === 'standard') return [r, g, b];
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  switch (style) {
    case 'ip_rich':
      return [(r - 128) * 1.24 + 124, (g - 128) * 1.24 + 124, (b - 128) * 1.24 + 122];
    case 'ip_vibrant':
      return [lum + (r - lum) * 1.32 + 4, lum + (g - lum) * 1.32 + 3, lum + (b - lum) * 1.32 + 2];
    case 'ip_warm':
      return [r * 1.11 + 6, g * 1.03 + 2, b * 0.88];
    case 'ip_cool':
      return [r * 0.9, g * 1.01 + 2, b * 1.14 + 6];
    case 'ip_bw': {
      const bw = (lum - 128) * 1.36 + 128;
      return [bw, bw, bw];
    }
    case 'ip_luminous':
      return [r * 1.06 + (255 - r) * 0.08, g * 1.06 + (255 - g) * 0.08, b * 1.05 + (255 - b) * 0.07];
    case 'ip_dramatic':
      return [
        lum * 0.25 + ((r - 128) * 1.32 + 120) * 0.75,
        lum * 0.25 + ((g - 128) * 1.32 + 120) * 0.75,
        lum * 0.25 + ((b - 128) * 1.32 + 124) * 0.75,
      ];
    case 'px_realtone': {
      const sw = r > g && g > b ? 1.05 : 1.0;
      return [r * sw + 3, g * 1.02 + 2, b * 0.98 + 2];
    }
    case 'px_pop':
      return [
        (lum + (r - lum) * 1.28 - 128) * 1.12 + 128,
        (lum + (g - lum) * 1.28 - 128) * 1.12 + 128,
        (lum + (b - lum) * 1.28 - 128) * 1.12 + 128,
      ];
    case 'px_haze':
      return [r * 0.88 + 22, g * 0.9 + 24, b * 0.92 + 28];
    case 'px_noir': {
      const n = (lum - 128) * 1.48 + 124;
      return [n * 0.98, n * 0.99, n * 1.03];
    }
    case 'px_golden':
      return [r * 1.16 + 8, g * 1.06 + 4, b * 0.82];
    default:
      return [r, g, b];
  }
}

export function applyPhotographicStyleInPlace(oData: Uint8ClampedArray, style: string): void {
  if (style === 'standard') return;
  const len = oData.length;
  switch (style) {
    case 'ip_rich':
      for (let i = 0; i < len; i += 4) {
        const r = (oData[i] - 128) * 1.24 + 124;
        const g = (oData[i + 1] - 128) * 1.24 + 124;
        const b = (oData[i + 2] - 128) * 1.24 + 122;
        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      return;
    case 'ip_vibrant':
      for (let i = 0; i < len; i += 4) {
        const r0 = oData[i];
        const g0 = oData[i + 1];
        const b0 = oData[i + 2];
        const lum = 0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0;
        const r = lum + (r0 - lum) * 1.32 + 4;
        const g = lum + (g0 - lum) * 1.32 + 3;
        const b = lum + (b0 - lum) * 1.32 + 2;
        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      return;
    case 'ip_warm':
      for (let i = 0; i < len; i += 4) {
        const r = oData[i] * 1.11 + 6;
        const g = oData[i + 1] * 1.03 + 2;
        const b = oData[i + 2] * 0.88;
        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      return;
    case 'ip_cool':
      for (let i = 0; i < len; i += 4) {
        const r = oData[i] * 0.9;
        const g = oData[i + 1] * 1.01 + 2;
        const b = oData[i + 2] * 1.14 + 6;
        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      return;
    case 'ip_bw':
      for (let i = 0; i < len; i += 4) {
        const lum = 0.2126 * oData[i] + 0.7152 * oData[i + 1] + 0.0722 * oData[i + 2];
        const bw = (lum - 128) * 1.36 + 128;
        const c = bw < 0 ? 0 : bw > 255 ? 255 : bw;
        oData[i] = c;
        oData[i + 1] = c;
        oData[i + 2] = c;
      }
      return;
    case 'ip_luminous':
      for (let i = 0; i < len; i += 4) {
        const r0 = oData[i];
        const g0 = oData[i + 1];
        const b0 = oData[i + 2];
        const r = r0 * 1.06 + (255 - r0) * 0.08;
        const g = g0 * 1.06 + (255 - g0) * 0.08;
        const b = b0 * 1.05 + (255 - b0) * 0.07;
        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      return;
    case 'ip_dramatic':
      for (let i = 0; i < len; i += 4) {
        const r0 = oData[i];
        const g0 = oData[i + 1];
        const b0 = oData[i + 2];
        const lum = 0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0;
        const base = lum * 0.25;
        const r = base + ((r0 - 128) * 1.32 + 120) * 0.75;
        const g = base + ((g0 - 128) * 1.32 + 120) * 0.75;
        const b = base + ((b0 - 128) * 1.32 + 124) * 0.75;
        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      return;
    case 'px_realtone':
      for (let i = 0; i < len; i += 4) {
        const r0 = oData[i];
        const g0 = oData[i + 1];
        const b0 = oData[i + 2];
        const sw = r0 > g0 && g0 > b0 ? 1.05 : 1.0;
        const r = r0 * sw + 3;
        const g = g0 * 1.02 + 2;
        const b = b0 * 0.98 + 2;
        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      return;
    case 'px_pop':
      for (let i = 0; i < len; i += 4) {
        const r0 = oData[i];
        const g0 = oData[i + 1];
        const b0 = oData[i + 2];
        const lum = 0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0;
        const r = (lum + (r0 - lum) * 1.28 - 128) * 1.12 + 128;
        const g = (lum + (g0 - lum) * 1.28 - 128) * 1.12 + 128;
        const b = (lum + (b0 - lum) * 1.28 - 128) * 1.12 + 128;
        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      return;
    case 'px_haze':
      for (let i = 0; i < len; i += 4) {
        const r = oData[i] * 0.88 + 22;
        const g = oData[i + 1] * 0.9 + 24;
        const b = oData[i + 2] * 0.92 + 28;
        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      return;
    case 'px_noir':
      for (let i = 0; i < len; i += 4) {
        const lum = 0.2126 * oData[i] + 0.7152 * oData[i + 1] + 0.0722 * oData[i + 2];
        const n = (lum - 128) * 1.48 + 124;
        const r = n * 0.98;
        const g = n * 0.99;
        const b = n * 1.03;
        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      return;
    case 'px_golden':
      for (let i = 0; i < len; i += 4) {
        const r = oData[i] * 1.16 + 8;
        const g = oData[i + 1] * 1.06 + 4;
        const b = oData[i + 2] * 0.82;
        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
      return;
  }
}

const toneLutR = new Float32Array(256);
const toneLutG = new Float32Array(256);
const toneLutB = new Float32Array(256);

export function applyStudioGradingAndDetail(
  oData: Uint8ClampedArray,
  workW: number,
  workH: number,
  now: number,
  params: {
    light: LightState;
    color: ColorState;
    detail: DetailState;
    fx: FxState;
    wbKelvin: number;
    wbTint: number;
    focusPoint: { x: number; y: number };
    focusMode: ProState['focusMode'];
  }
) {
  const { light: L, color: C, detail: D, fx: FX, wbKelvin, wbTint, focusPoint, focusMode } = params;
  const total = workW * workH;
  const fadeNorm = FX.fade.on ? FX.fade.amount / 100 : 0;

  const kelvinNorm = (wbKelvin - 5500) / 3000;
  const studioTintNorm = wbTint / 100;
  const tempNorm = Math.max(-1.5, Math.min(1.5, kelvinNorm + C.temperature / 100));
  const tintNorm = Math.max(-1.5, Math.min(1.5, studioTintNorm + C.tint / 100));

  const gainR = 1 + tempNorm * 0.24 + tintNorm * 0.08;
  const gainG = 1 - tintNorm * 0.16;
  const gainB = 1 - tempNorm * 0.24 + tintNorm * 0.08;

  const evGain = Math.pow(2, L.exposure);
  const brightShift = L.brightness * 0.95;
  const cFactor = 1 + L.contrast / 115;

  let hasHsl = false;
  for (let i = 0; i < HSL_BANDS.length; i++) {
    const b = C.hsl[HSL_BANDS[i].key];
    if (b.h !== 0 || b.s !== 0 || b.l !== 0) {
      hasHsl = true;
      break;
    }
  }
  const hasToneCurves = L.highlights !== 0 || L.shadows !== 0 || L.whites !== 0 || L.blacks !== 0;
  const hasSatVib = C.saturation !== 0 || C.vibrance !== 0;
  const hasTonePass =
    L.exposure !== 0 ||
    L.brightness !== 0 ||
    L.contrast !== 0 ||
    hasToneCurves ||
    hasSatVib ||
    hasHsl ||
    fadeNorm > 0.001 ||
    Math.abs(tempNorm) > 0.001 ||
    Math.abs(tintNorm) > 0.001;

  if (hasTonePass) {
    for (let i = 0; i < 256; i++) {
      let r = i;
      let g = i;
      let b = i;
      if (L.exposure !== 0) {
        r *= evGain;
        g *= evGain;
        b *= evGain;
        if (evGain > 1) {
          const k = 1 - 1 / Math.pow(evGain, 0.35);
          r = (255 * r) / (r + 255 * k + 1e-4);
          g = (255 * g) / (g + 255 * k + 1e-4);
          b = (255 * b) / (b + 255 * k + 1e-4);
        }
      }
      r *= gainR;
      g *= gainG;
      b *= gainB;
      if (L.brightness !== 0 || L.contrast !== 0) {
        r = (r - 128) * cFactor + 128 + brightShift;
        g = (g - 128) * cFactor + 128 + brightShift;
        b = (b - 128) * cFactor + 128 + brightShift;
      }
      if (fadeNorm > 0.001) {
        const floor = fadeNorm * 44;
        const comp = 1 - fadeNorm * 0.24;
        r = r * comp + floor;
        g = g * comp + floor;
        b = b * comp + floor * 1.06;
      }
      toneLutR[i] = r;
      toneLutG[i] = g;
      toneLutB[i] = b;
    }

    const highAmt = L.highlights / 100;
    const shadAmt = L.shadows / 100;
    const whiteAmt = L.whites / 100;
    const blackAmt = L.blacks / 100;
    const satFactor = 1 + C.saturation / 100;
    const vibAmt = C.vibrance / 100;

    for (let i = 0; i < oData.length; i += 4) {
      let r = toneLutR[oData[i]];
      let g = toneLutG[oData[i + 1]];
      let b = toneLutB[oData[i + 2]];

      if (hasToneCurves) {
        const lum = Math.max(0, Math.min(255, 0.2126 * r + 0.7152 * g + 0.0722 * b));
        const t = lum / 255;
        const invT = 1 - t;
        const shadMask = invT * invT;
        const highMask = t * t;
        const delta =
          shadAmt * shadMask * 78 +
          highAmt * highMask * 78 +
          blackAmt * shadMask * invT * invT * 64 +
          whiteAmt * highMask * t * t * 64;
        r += delta;
        g += delta;
        b += delta;
      }

      if (hasSatVib) {
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const satEst = maxC > 1 ? (maxC - minC) / maxC : 0;
        const skinProtect = r > g && g > b ? 0.62 : 1.0;
        const totalSat = Math.max(0, satFactor + vibAmt * (1 - satEst) * skinProtect);
        r = gray + (r - gray) * totalSat;
        g = gray + (g - gray) * totalSat;
        b = gray + (b - gray) * totalSat;
      }

      if (hasHsl) {
        const cr = r < 0 ? 0 : r > 255 ? 255 : r;
        const cg = g < 0 ? 0 : g > 255 ? 255 : g;
        const cb = b < 0 ? 0 : b > 255 ? 255 : b;
        let [hDeg, sVal, lVal] = rgbToHsl(cr, cg, cb);
        if (sVal > 0.02) {
          let dH = 0;
          let dS = 0;
          let dL = 0;
          for (let bi = 0; bi < HSL_BANDS.length; bi++) {
            const band = HSL_BANDS[bi];
            const adj = C.hsl[band.key];
            if (adj.h === 0 && adj.s === 0 && adj.l === 0) continue;
            let diff = Math.abs(hDeg - band.center);
            if (diff > 180) diff = 360 - diff;
            if (diff < band.width) {
              const w = 0.5 * (1 + Math.cos((Math.PI * diff) / band.width));
              dH += adj.h * 0.32 * w;
              dS += (adj.s / 100) * w;
              dL += (adj.l / 100) * 0.42 * w;
            }
          }
          if (dH !== 0 || dS !== 0 || dL !== 0) {
            hDeg += dH;
            sVal = Math.max(0, Math.min(1, sVal * (1 + dS)));
            lVal = Math.max(0, Math.min(1, lVal + dL * (1 - Math.abs(lVal - 0.5))));
            [r, g, b] = hslToRgb(hDeg, sVal, lVal);
          }
        }
      }

      oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
      oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
    }
  }

  const effSharp = Math.max(D.sharpness, FX.sharpen.on ? FX.sharpen.amount : 0);
  const hasDetail =
    effSharp > 0 ||
    D.structure !== 0 ||
    D.clarity !== 0 ||
    D.texture !== 0 ||
    D.dehaze !== 0 ||
    D.nrLum > 0 ||
    D.nrColor > 0;

  if (hasDetail) {
    const lum = getFloat32Scratch(1, total);
    for (let i = 0, p = 0; i < oData.length; i += 4, p++) {
      lum[p] = 0.2126 * oData[i] + 0.7152 * oData[i + 1] + 0.0722 * oData[i + 2];
    }
    const blurFine = computeSeparableBoxBlur(lum, workW, workH, 1, getFloat32Scratch(2, total));
    const blurMed =
      D.texture !== 0 || D.nrLum > 0
        ? computeSeparableBoxBlur(lum, workW, workH, 3, getFloat32Scratch(3, total))
        : blurFine;
    const blurBroad =
      D.clarity !== 0 || D.dehaze !== 0
        ? computeSeparableBoxBlur(lum, workW, workH, 10, getFloat32Scratch(4, total))
        : blurMed;

    let cbBlur: Float32Array | null = null;
    let crBlur: Float32Array | null = null;
    if (D.nrColor > 0) {
      const cbArr = getFloat32Scratch(5, total);
      const crArr = getFloat32Scratch(6, total);
      for (let i = 0, p = 0; i < oData.length; i += 4, p++) {
        cbArr[p] = oData[i + 2] - lum[p];
        crArr[p] = oData[i] - lum[p];
      }
      const cRad = Math.max(1, Math.round(1 + (D.nrColor / 100) * 3));
      cbBlur = computeSeparableBoxBlur(cbArr, workW, workH, cRad, getFloat32Scratch(7, total));
      crBlur = computeSeparableBoxBlur(crArr, workW, workH, cRad, getFloat32Scratch(8, total));
    }

    const sharpGain = (effSharp / 100) * 1.15;
    const structGain = (D.structure / 100) * 0.85;
    const texGain = (D.texture / 100) * 0.78;
    const clarityGain = (D.clarity / 100) * 0.72;
    const dehazeAmt = D.dehaze / 100;
    const nrLumAmt = (D.nrLum / 100) * 0.85;
    const nrColAmt = (D.nrColor / 100) * 0.92;

    for (let i = 0, p = 0; i < oData.length; i += 4, p++) {
      let r = oData[i];
      let g = oData[i + 1];
      let b = oData[i + 2];
      const l0 = lum[p];

      if (cbBlur && crBlur) {
        const newCr = (r - l0) * (1 - nrColAmt) + crBlur[p] * nrColAmt;
        const newCb = (b - l0) * (1 - nrColAmt) + cbBlur[p] * nrColAmt;
        r = l0 + newCr;
        b = l0 + newCb;
        g = (l0 - 0.2126 * r - 0.0722 * b) / 0.7152;
      }

      let lDelta = 0;
      const highFreq = l0 - blurFine[p];
      if (sharpGain > 0) lDelta += Math.max(-24, Math.min(24, highFreq)) * sharpGain;
      if (structGain !== 0) lDelta += highFreq * structGain;
      if (texGain !== 0) lDelta += (blurFine[p] - blurMed[p]) * texGain;
      if (clarityGain !== 0) {
        const midWeight = Math.max(0.15, 1 - Math.abs(l0 / 255 - 0.5) * 1.6);
        lDelta += (l0 - blurBroad[p]) * clarityGain * midWeight;
      }
      if (nrLumAmt > 0) {
        const flatMask = Math.max(0, 1 - Math.abs(highFreq) / 22);
        lDelta += (blurMed[p] - l0) * nrLumAmt * flatMask;
      }
      r += lDelta;
      g += lDelta;
      b += lDelta;

      if (dehazeAmt !== 0) {
        if (dehazeAmt > 0) {
          const darkProxy = Math.min(r, g, b) / 255;
          const clearGain = 1 + dehazeAmt * 0.34;
          const blackCut = dehazeAmt * 28 * (0.4 + 0.6 * darkProxy);
          r = (r - blackCut) * clearGain;
          g = (g - blackCut) * clearGain;
          b = (b - blackCut) * clearGain;
        } else {
          const mix = -dehazeAmt * 0.58;
          r = r * (1 - mix) + 218 * mix;
          g = g * (1 - mix) + 226 * mix;
          b = b * (1 - mix) + 236 * mix;
        }
      }
      oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
      oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
    }
  }

  // Quick Focus Mode or FX Blur
  const quickSoft = focusMode === 'soft' ? 42 : 0;
  const effBlurAmt = FX.blur.on ? Math.max(FX.blur.amount, quickSoft) : quickSoft;
  const effBlurMode = FX.blur.on ? FX.blur.mode : focusMode === 'soft' ? 'radial' : 'uniform';

  if (effBlurAmt > 0) {
    const rArr = getFloat32Scratch(9, total);
    const gArr = getFloat32Scratch(10, total);
    const bArr = getFloat32Scratch(11, total);
    for (let p = 0, i = 0; p < total; p++, i += 4) {
      rArr[p] = oData[i];
      gArr[p] = oData[i + 1];
      bArr[p] = oData[i + 2];
    }
    const rad = Math.max(1, Math.round((effBlurAmt / 100) * 10));
    const rb = computeSeparableBoxBlur(rArr, workW, workH, rad, getFloat32Scratch(12, total));
    const gb = computeSeparableBoxBlur(gArr, workW, workH, rad, getFloat32Scratch(13, total));
    const bb = computeSeparableBoxBlur(bArr, workW, workH, rad, getFloat32Scratch(14, total));
    const cx = focusPoint.x;
    const cy = focusPoint.y;
    const aspect = Math.min(1.25, Math.max(0.8, workW / Math.max(1, workH)));
    for (let y = 0; y < workH; y++) {
      const v = y / workH;
      for (let x = 0; x < workW; x++) {
        const u = x / workW;
        const p = y * workW + x;
        const dst = p * 4;
        const wBlur =
          effBlurMode === 'radial'
            ? Math.max(0, Math.min(1, (Math.sqrt(((u - cx) * aspect) ** 2 + (v - cy) ** 2) - 0.12) / 0.34))
            : 1.0;
        oData[dst] = rArr[p] * (1 - wBlur) + rb[p] * wBlur;
        oData[dst + 1] = gArr[p] * (1 - wBlur) + gb[p] * wBlur;
        oData[dst + 2] = bArr[p] * (1 - wBlur) + bb[p] * wBlur;
      }
    }
  }

  if (FX.ca.on && FX.ca.amount > 0) {
    const copy = getUint8Scratch(1, oData.length);
    copy.set(oData);
    const maxShift = (FX.ca.amount / 100) * Math.max(2, workW * 0.022);
    for (let y = 0; y < workH; y++) {
      const vn = (y / workH - 0.5) * 2;
      for (let x = 0; x < workW; x++) {
        const un = (x / workW - 0.5) * 2;
        const shift = Math.sqrt(un * un + vn * vn) * maxShift;
        const rx = Math.max(0, Math.min(workW - 1, Math.round(x + un * shift)));
        const ry = Math.max(0, Math.min(workH - 1, Math.round(y + vn * shift * 0.4)));
        const bx = Math.max(0, Math.min(workW - 1, Math.round(x - un * shift)));
        const by = Math.max(0, Math.min(workH - 1, Math.round(y - vn * shift * 0.4)));
        const dst = (y * workW + x) * 4;
        oData[dst] = copy[(ry * workW + rx) * 4];
        oData[dst + 2] = copy[(by * workW + bx) * 4 + 2];
      }
    }
  }

  if (FX.grain.on && FX.grain.intensity > 0) {
    const gAmp = (FX.grain.intensity / 100) * 26;
    const sizeNorm = Math.max(0, Math.min(1, (FX.grain.size - 1) / 3));
    const coarseMix = sizeNorm * 0.68;
    const fineMix = 1 - coarseMix;
    const rough = FX.grain.roughness / 100;
    const tick = Math.floor(now / 42);
    for (let y = 0; y < workH; y++) {
      const gy = y >> 1;
      for (let x = 0; x < workW; x++) {
        const gx = x >> 1;
        const nCoarse = ((((gx * 73856093) ^ (gy * 19349663) ^ (tick * 83492791)) & 255) / 255) - 0.5;
        const nFine = ((((x * 48271) ^ (y * 16807) ^ (tick * 31)) & 255) / 255) - 0.5;
        const mixed = nFine * (fineMix + (1 - rough) * 0.25) + nCoarse * (coarseMix + rough * 0.25);
        const grainVal = (mixed / (1 + 0.25)) * gAmp;
        const dst = (y * workW + x) * 4;
        const r = oData[dst] + grainVal;
        const g = oData[dst + 1] + grainVal;
        const b = oData[dst + 2] + grainVal;
        oData[dst] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[dst + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[dst + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
    }
  }

  if (FX.vignette.on && FX.vignette.intensity !== 0) {
    const vInt = FX.vignette.intensity / 100;
    const mid = 0.22 + (FX.vignette.midpoint / 100) * 0.68;
    const feath = Math.max(0.08, 0.12 + (FX.vignette.feather / 100) * 0.72);
    for (let y = 0; y < workH; y++) {
      const vn = (y / workH - 0.5) * 1.414;
      for (let x = 0; x < workW; x++) {
        const un = (x / workW - 0.5) * 1.414;
        const dist = Math.sqrt(un * un + vn * vn);
        const t = Math.max(0, Math.min(1, (dist - mid) / feath));
        const smoothT = t * t * (3 - 2 * t);
        const dst = (y * workW + x) * 4;
        if (vInt > 0) {
          const mult = Math.max(0.04, 1 - smoothT * vInt * 0.92);
          oData[dst] *= mult;
          oData[dst + 1] *= mult;
          oData[dst + 2] *= mult;
        } else {
          const lift = smoothT * -vInt * 175;
          oData[dst] = Math.min(255, oData[dst] + lift);
          oData[dst + 1] = Math.min(255, oData[dst + 1] + lift);
          oData[dst + 2] = Math.min(255, oData[dst + 2] + lift);
        }
      }
    }
  }
}

/**
 * Real-time Retro-Shift Engine:
 * Dynamically mutates color matrices, dye curves, organic exposure flutter,
 * VHS chroma delay, and celluloid flicker during live preview & video recording.
 */
export function applyRetroShiftPixelPass(
  oData: Uint8ClampedArray,
  workW: number,
  workH: number,
  now: number,
  profile: RetroShiftProfile,
  intensityPct: number
): { gateX: number; gateY: number; meterShift: number } {
  if (profile === 'off' || intensityPct <= 0) {
    return { gateX: 0, gateY: 0, meterShift: 0 };
  }

  const amt = Math.max(0, Math.min(1, intensityPct / 100));
  const t = now * 0.001;

  if (profile === 'kodachrome_drift') {
    const waveA = Math.sin(t * 0.75);
    const waveB = Math.cos(t * 0.42);
    const flutter = 1 + (Math.sin(t * 9.5) * 0.025 + Math.sin(t * 3.1) * 0.02) * amt;
    const warmR = 1 + (0.08 + 0.06 * waveA) * amt;
    const warmG = 1 + (0.02 + 0.03 * waveB) * amt;
    const coolB = 1 - (0.06 - 0.05 * waveA) * amt;
    const shadowCyan = (0.5 + 0.5 * waveB) * 14 * amt;

    for (let i = 0; i < oData.length; i += 4) {
      let r = oData[i] * flutter * warmR;
      let g = oData[i + 1] * flutter * warmG;
      let b = oData[i + 2] * flutter * coolB;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const shad = Math.max(0, 1 - lum / 128);
      g += shad * shadowCyan * 0.65;
      b += shad * shadowCyan;
      r = Math.min(255, r + (1 - shad) * 6 * amt);
      oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
      oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
    }
    return {
      gateX: Math.sin(t * 5.3) * 1.1 * amt,
      gateY: Math.cos(t * 4.1) * 1.4 * amt,
      meterShift: waveA * 0.18 * amt,
    };
  }

  if (profile === 'super8_celluloid') {
    const frameStep = Math.floor(now / 55); // ~18fps celluloid cadence
    const flicker = 1 + Math.sin(frameStep * 2.17) * 0.065 * amt;
    const sepiaWave = 0.5 + 0.5 * Math.sin(t * 0.65);
    const scratchX = Math.floor(((Math.sin(frameStep * 13.7) * 0.5 + 0.5) * 0.8 + 0.1) * workW);
    const hasScratch = (frameStep % 5) === 0;

    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const i = (y * workW + x) * 4;
        let r = oData[i] * flicker * (1 + 0.12 * amt);
        let g = oData[i + 1] * flicker * (1 + 0.04 * amt);
        let b = oData[i + 2] * flicker * (1 - 0.14 * amt);

        // Warm film shoulder lift
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const toe = Math.max(0, 1 - lum / 95);
        r += toe * 14 * sepiaWave * amt;
        g += toe * 7 * sepiaWave * amt;
        b += toe * 4 * amt;

        if (hasScratch && Math.abs(x - scratchX) === 0 && ((y + frameStep * 7) % 19) < 12) {
          r += 48 * amt;
          g += 44 * amt;
          b += 36 * amt;
        }
        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
    }
    return {
      gateX: Math.sin(frameStep * 7.3) * 1.9 * amt,
      gateY: Math.cos(frameStep * 11.1) * 2.3 * amt,
      meterShift: Math.sin(frameStep * 2.17) * 0.25 * amt,
    };
  }

  if (profile === 'vhs_magnetics') {
    const copy = getUint8Scratch(2, oData.length);
    copy.set(oData);
    const chromaShift = Math.max(1, Math.round((2 + Math.sin(t * 2.4) * 2.5) * amt));
    const headBandY = ((t * 0.22) % 1);
    for (let y = 0; y < workH; y++) {
      const v = y / workH;
      const bandDist = Math.abs(v - headBandY);
      const tear = bandDist < 0.05 ? Math.round(Math.sin(y * 0.8 + t * 18) * 7 * amt * (1 - bandDist / 0.05)) : 0;
      const wobble = Math.round(Math.sin(v * 28 + t * 5) * 1.5 * amt) + tear;
      for (let x = 0; x < workW; x++) {
        const dst = (y * workW + x) * 4;
        const rx = Math.max(0, Math.min(workW - 1, x + wobble + chromaShift));
        const gx = Math.max(0, Math.min(workW - 1, x + wobble));
        const bx = Math.max(0, Math.min(workW - 1, x + wobble - chromaShift));
        let r = copy[(y * workW + rx) * 4];
        let g = copy[(y * workW + gx) * 4 + 1];
        let b = copy[(y * workW + bx) * 4 + 2];
        if (bandDist < 0.04) {
          const snow = ((((x * 19349663) ^ (y * 83492791) ^ Math.floor(t * 45)) & 255) / 255) * 55 * amt;
          r += snow;
          g += snow;
          b += snow;
        }
        oData[dst] = r > 255 ? 255 : r;
        oData[dst + 1] = g > 255 ? 255 : g;
        oData[dst + 2] = b > 255 ? 255 : b;
      }
    }
    return { gateX: 0, gateY: Math.sin(t * 14) * 0.8 * amt, meterShift: 0 };
  }

  // chromatic_prism: dynamic split-tone & palette drift during recording
  const phase = t * 0.9;
  const hiR = Math.cos(phase) * 32 * amt;
  const hiG = Math.cos(phase + 2.09) * 24 * amt;
  const hiB = Math.cos(phase + 4.18) * 32 * amt;
  const shR = Math.cos(phase + Math.PI) * 26 * amt;
  const shG = Math.cos(phase + Math.PI + 2.09) * 22 * amt;
  const shB = Math.cos(phase + Math.PI + 4.18) * 28 * amt;

  for (let i = 0; i < oData.length; i += 4) {
    const r0 = oData[i];
    const g0 = oData[i + 1];
    const b0 = oData[i + 2];
    const lumNorm = (0.299 * r0 + 0.587 * g0 + 0.114 * b0) / 255;
    const hiW = lumNorm;
    const shW = 1 - lumNorm;
    const r = r0 + hiR * hiW + shR * shW;
    const g = g0 + hiG * hiW + shG * shW;
    const b = b0 + hiB * hiW + shB * shW;
    oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }

  return { gateX: 0, gateY: 0, meterShift: Math.sin(phase) * 0.22 * amt };
}
