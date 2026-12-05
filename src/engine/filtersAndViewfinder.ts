import { ProState } from '../types/camera';
import { computeSeparableBoxBlur } from './colorAndGrading';

const ASCII_RAMP = ' .\'`^",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$';

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export interface ComputationalBuffers {
  mtR: Float32Array | null;
  mtG: Float32Array | null;
  mtB: Float32Array | null;
  prevGray: Float32Array | null;
  leActive: boolean;
  leStart: number;
  leDurationMs: number;
  leFrames: number;
  leAccR: Float32Array | null;
  leAccG: Float32Array | null;
  leAccB: Float32Array | null;
  ltR: Float32Array | null;
  ltG: Float32Array | null;
  ltB: Float32Array | null;
  sdR: Float32Array | null;
  sdG: Float32Array | null;
  sdB: Float32Array | null;
  sdPrevR?: Float32Array | null;
  sdPrevG?: Float32Array | null;
  sdPrevB?: Float32Array | null;
  sdPrevLum: Float32Array | null;
}

export function computeSubjectMask(
  oData: Uint8ClampedArray,
  workW: number,
  workH: number,
  focusPoint: { x: number; y: number },
  radiusSetting: number
): Float32Array {
  const total = workW * workH;
  const mask = new Float32Array(total);
  const cx = focusPoint.x;
  const cy = focusPoint.y;
  const focalRadius = 0.085 + (radiusSetting / 100) * 0.21;
  const innerRadius = focalRadius * 0.55;
  const outerRadius = focalRadius * 1.75;
  const aspect = Math.min(1.25, Math.max(0.8, workW / Math.max(1, workH)));

  const sx = Math.max(0, Math.min(workW - 1, Math.round(cx * workW)));
  const sy = Math.max(0, Math.min(workH - 1, Math.round(cy * workH)));
  let refR = 0;
  let refG = 0;
  let refB = 0;
  let refCount = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const yy = Math.max(0, Math.min(workH - 1, sy + dy));
    for (let dx = -1; dx <= 1; dx++) {
      const xx = Math.max(0, Math.min(workW - 1, sx + dx));
      const si = (yy * workW + xx) * 4;
      refR += oData[si];
      refG += oData[si + 1];
      refB += oData[si + 2];
      refCount++;
    }
  }
  refR /= refCount;
  refG /= refCount;
  refB /= refCount;

  for (let y = 0; y < workH; y++) {
    const v = y / workH;
    for (let x = 0; x < workW; x++) {
      const u = x / workW;
      const p = y * workW + x;
      const i = p * 4;

      const dist = Math.hypot((u - cx) * aspect, v - cy);
      if (dist <= innerRadius) {
        mask[p] = 1;
        continue;
      }
      if (dist >= outerRadius) {
        mask[p] = 0;
        continue;
      }

      const tDist = 1 - (dist - innerRadius) / Math.max(0.001, outerRadius - innerRadius);
      const cDist = Math.hypot(oData[i] - refR, oData[i + 1] - refG, oData[i + 2] - refB) / 442;
      const colorMatch = Math.max(0, 1 - cDist * 2.2);
      const rawMask = Math.max(0, Math.min(1, tDist * (0.65 + 0.55 * colorMatch)));
      mask[p] = rawMask * rawMask * (3 - 2 * rawMask);
    }
  }
  return computeSeparableBoxBlur(mask, workW, workH, 2);
}

export function applyCinemaProPreEffects(
  oData: Uint8ClampedArray,
  workW: number,
  workH: number,
  now: number,
  P: ProState,
  comp: ComputationalBuffers,
  onLongExpComplete: () => void,
  onLongExpProgress?: (elapsed: number, duration: number, frames: number) => void,
  activeMode?: string
) {
  const total = workW * workH;

  if (P.fisheye.on && P.fisheye.strength !== 0) {
    const copy = new Uint8ClampedArray(oData);
    const k = (P.fisheye.strength / 100) * 1.45;
    const cx = P.fisheye.cx / 100;
    const cy = P.fisheye.cy / 100;
    for (let y = 0; y < workH; y++) {
      const v = y / workH;
      for (let x = 0; x < workW; x++) {
        const u = x / workW;
        const dx = u - cx;
        const dy = v - cy;
        const r = Math.hypot(dx, dy);
        let su = u;
        let sv = v;
        if (r > 0.0001) {
          const factor = k > 0 ? Math.pow(r, 1 + k * 0.85) / r : Math.pow(r, 1 / (1 - k * 0.85)) / r;
          su = cx + dx * factor;
          sv = cy + dy * factor;
        }
        const sx = Math.max(0, Math.min(workW - 1, Math.round(su * (workW - 1))));
        const sy = Math.max(0, Math.min(workH - 1, Math.round(sv * (workH - 1))));
        const dst = (y * workW + x) * 4;
        const srcI = (sy * workW + sx) * 4;
        oData[dst] = copy[srcI];
        oData[dst + 1] = copy[srcI + 1];
        oData[dst + 2] = copy[srcI + 2];
      }
    }
  }

  if (P.kaleidoscope.on) {
    const copy = new Uint8ClampedArray(oData);
    const segs = Math.max(4, P.kaleidoscope.segments);
    const slice = (Math.PI * 2) / segs;
    const rotRad = (P.kaleidoscope.rotation * Math.PI) / 180;
    const cx = P.kaleidoscope.cx / 100;
    const cy = P.kaleidoscope.cy / 100;
    for (let y = 0; y < workH; y++) {
      const v = y / workH;
      for (let x = 0; x < workW; x++) {
        const u = x / workW;
        const dx = u - cx;
        const dy = v - cy;
        const r = Math.hypot(dx, dy);
        let ang = Math.atan2(dy, dx) + rotRad;
        ang = ((ang % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const segIdx = Math.floor(ang / slice);
        let localAng = ang - segIdx * slice;
        if (segIdx % 2 === 1) localAng = slice - localAng;
        const finalAng = localAng - rotRad;
        const su = Math.max(0, Math.min(1, cx + Math.cos(finalAng) * r));
        const sv = Math.max(0, Math.min(1, cy + Math.sin(finalAng) * r));
        const sx = Math.round(su * (workW - 1));
        const sy = Math.round(sv * (workH - 1));
        const dst = (y * workW + x) * 4;
        const srcI = (sy * workW + sx) * 4;
        oData[dst] = copy[srcI];
        oData[dst + 1] = copy[srcI + 1];
        oData[dst + 2] = copy[srcI + 2];
      }
    }
  }

  if (P.mirror.on) {
    const copy = new Uint8ClampedArray(oData);
    const mx = P.mirror.x / 100;
    const my = P.mirror.y / 100;
    const mm = P.mirror.mode;
    for (let y = 0; y < workH; y++) {
      const v = y / workH;
      for (let x = 0; x < workW; x++) {
        const u = x / workW;
        let su = u;
        let sv = v;
        if (mm === 'horizontal' || mm === 'four_way') {
          if (u > mx) su = Math.max(0, Math.min(1, 2 * mx - u));
        }
        if (mm === 'vertical' || mm === 'four_way') {
          if (v > my) sv = Math.max(0, Math.min(1, 2 * my - v));
        }
        if (mm === 'multi_panel') {
          su = (u * 2) % 1;
          if (Math.floor(u * 2) % 2 === 1) su = 1 - su;
          sv = (v * 2) % 1;
          if (Math.floor(v * 2) % 2 === 1) sv = 1 - sv;
        }
        const sx = Math.round(su * (workW - 1));
        const sy = Math.round(sv * (workH - 1));
        const dst = (y * workW + x) * 4;
        const srcI = (sy * workW + sx) * 4;
        oData[dst] = copy[srcI];
        oData[dst + 1] = copy[srcI + 1];
        oData[dst + 2] = copy[srcI + 2];
      }
    }
  }

  if (P.rgbSplit.on && P.rgbSplit.dist > 0) {
    const copy = new Uint8ClampedArray(oData);
    const rad = (P.rgbSplit.angle * Math.PI) / 180;
    const dist = (P.rgbSplit.dist / 45) * Math.max(3, workW * 0.055);
    const dx = Math.cos(rad) * dist;
    const dy = Math.sin(rad) * dist;
    const alpha = P.rgbSplit.intensity / 100;
    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const rx = Math.max(0, Math.min(workW - 1, Math.round(x + dx)));
        const ry = Math.max(0, Math.min(workH - 1, Math.round(y + dy)));
        const bx = Math.max(0, Math.min(workW - 1, Math.round(x - dx)));
        const by = Math.max(0, Math.min(workH - 1, Math.round(y - dy)));
        const dst = (y * workW + x) * 4;
        const rSplit = copy[(ry * workW + rx) * 4];
        const bSplit = copy[(by * workW + bx) * 4 + 2];
        oData[dst] = oData[dst] * (1 - alpha) + rSplit * alpha;
        oData[dst + 2] = oData[dst + 2] * (1 - alpha) + bSplit * alpha;
      }
    }
  }

  if (P.motionTrails.on) {
    if (!comp.mtR || comp.mtR.length !== total) {
      comp.mtR = new Float32Array(total);
      comp.mtG = new Float32Array(total);
      comp.mtB = new Float32Array(total);
      comp.prevGray = new Float32Array(total);
      for (let p = 0, i = 0; p < total; p++, i += 4) {
        comp.mtR[p] = oData[i];
        comp.mtG[p] = oData[i + 1];
        comp.mtB[p] = oData[i + 2];
        comp.prevGray[p] = 0.299 * oData[i] + 0.587 * oData[i + 1] + 0.114 * oData[i + 2];
      }
    }
    const decay = P.motionTrails.length / 100;
    const blend = P.motionTrails.intensity / 100;
    for (let p = 0, i = 0; p < total; p++, i += 4) {
      const curG = 0.299 * oData[i] + 0.587 * oData[i + 1] + 0.114 * oData[i + 2];
      const diff = Math.abs(curG - (comp.prevGray ? comp.prevGray[p] : curG));
      if (comp.prevGray) comp.prevGray[p] = curG;
      const motionWeight = diff > 10 ? Math.min(1, diff / 38) : 0.15;
      const keep = decay * motionWeight;
      comp.mtR[p] = comp.mtR[p] * keep + oData[i] * (1 - keep);
      comp.mtG![p] = comp.mtG![p] * keep + oData[i + 1] * (1 - keep);
      comp.mtB![p] = comp.mtB![p] * keep + oData[i + 2] * (1 - keep);

      oData[i] = oData[i] * (1 - blend) + comp.mtR[p] * blend;
      oData[i + 1] = oData[i + 1] * (1 - blend) + comp.mtG![p] * blend;
      oData[i + 2] = oData[i + 2] * (1 - blend) + comp.mtB![p] * blend;
    }
  }

  if (P.lightTrails.on) {
    if (!comp.ltR || comp.ltR.length !== total) {
      comp.ltR = new Float32Array(total);
      comp.ltG = new Float32Array(total);
      comp.ltB = new Float32Array(total);
    }
    const decay = P.lightTrails.length / 100;
    const thresh = P.lightTrails.threshold;
    const bright = P.lightTrails.brightness / 100;
    for (let p = 0, i = 0; p < total; p++, i += 4) {
      const lum = 0.2126 * oData[i] + 0.7152 * oData[i + 1] + 0.0722 * oData[i + 2];
      comp.ltR[p] *= decay;
      comp.ltG![p] *= decay;
      comp.ltB![p] *= decay;
      if (lum >= thresh) {
        comp.ltR[p] = Math.max(comp.ltR[p], oData[i] * bright);
        comp.ltG![p] = Math.max(comp.ltG![p], oData[i + 1] * bright);
        comp.ltB![p] = Math.max(comp.ltB![p], oData[i + 2] * bright);
      }
      oData[i] = Math.min(255, Math.max(oData[i], comp.ltR[p]));
      oData[i + 1] = Math.min(255, Math.max(oData[i + 1], comp.ltG![p]));
      oData[i + 2] = Math.min(255, Math.max(oData[i + 2], comp.ltB![p]));
    }
  }

  if (activeMode === 'shutter_drag') {
    if (!comp.sdR || comp.sdR.length !== total) {
      comp.sdR = new Float32Array(total);
      comp.sdG = new Float32Array(total);
      comp.sdB = new Float32Array(total);
      comp.sdPrevLum = new Float32Array(total);
      for (let p = 0, i = 0; p < total; p++, i += 4) {
        comp.sdR[p] = oData[i];
        comp.sdG[p] = oData[i + 1];
        comp.sdB[p] = oData[i + 2];
        comp.sdPrevLum[p] = 0.2126 * oData[i] + 0.7152 * oData[i + 1] + 0.0722 * oData[i + 2];
      }
    }
    if (!comp.sdPrevR || comp.sdPrevR.length !== total) {
      comp.sdPrevR = new Float32Array(total);
      comp.sdPrevG = new Float32Array(total);
      comp.sdPrevB = new Float32Array(total);
    }
    comp.sdPrevR.set(comp.sdR);
    comp.sdPrevG!.set(comp.sdG!);
    comp.sdPrevB!.set(comp.sdB!);
    const prevR = comp.sdPrevR;
    const prevG = comp.sdPrevG!;
    const prevB = comp.sdPrevB!;
    const fx = P.focusPoint.x;
    const fy = P.focusPoint.y;
    const aspect = Math.min(1.25, Math.max(0.8, workW / Math.max(1, workH)));
    const shiftX = Math.round(Math.sin(now * 0.0028) * 1.4);
    const shiftY = Math.round(Math.cos(now * 0.0021) * 1.1);

    for (let y = 0; y < workH; y++) {
      const v = y / workH;
      const sy = Math.max(0, Math.min(workH - 1, y + shiftY));
      for (let x = 0; x < workW; x++) {
        const u = x / workW;
        const sx = Math.max(0, Math.min(workW - 1, x + shiftX));
        const p = y * workW + x;
        const sp = sy * workW + sx;
        const i = p * 4;

        const r0 = oData[i];
        const g0 = oData[i + 1];
        const b0 = oData[i + 2];
        const lum = 0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0;
        const diff = Math.abs(lum - comp.sdPrevLum![p]);
        comp.sdPrevLum![p] = lum;

        // Focal flash-freeze zone stays sharp while surroundings carry dragged trails
        const fDist = Math.hypot((u - fx) * aspect, v - fy);
        const focusFreeze = Math.max(0, Math.min(1, 1 - (fDist - 0.11) / 0.24));
        const motionCarry = diff > 9 ? Math.min(0.88, 0.54 + diff / 90) : lum > 158 ? 0.87 : 0.68;
        const keep = motionCarry * (1 - focusFreeze * 0.68);

        const trR = prevR[sp] * keep + r0 * (1 - keep);
        const trG = prevG[sp] * keep + g0 * (1 - keep);
        const trB = prevB[sp] * keep + b0 * (1 - keep);
        comp.sdR[p] = trR;
        comp.sdG![p] = trG;
        comp.sdB![p] = trB;

        // Luminous highlight ghosting blends additively outside the frozen core
        const liveWeight = 0.24 + focusFreeze * 0.64;
        const hiPeak = lum > 155 ? 0.25 : 0;
        const rMix = r0 * liveWeight + Math.max(trR, r0 * hiPeak) * (1 - liveWeight);
        const gMix = g0 * liveWeight + Math.max(trG, g0 * hiPeak) * (1 - liveWeight);
        const bMix = b0 * liveWeight + Math.max(trB, b0 * hiPeak) * (1 - liveWeight);

        oData[i] = rMix < 0 ? 0 : rMix > 255 ? 255 : rMix;
        oData[i + 1] = gMix < 0 ? 0 : gMix > 255 ? 255 : gMix;
        oData[i + 2] = bMix < 0 ? 0 : bMix > 255 ? 255 : bMix;
      }
    }
  }

  if (comp.leActive) {
    if (!comp.leAccR || comp.leAccR.length !== total) {
      comp.leAccR = new Float32Array(total);
      comp.leAccG = new Float32Array(total);
      comp.leAccB = new Float32Array(total);
      comp.leFrames = 0;
    }
    comp.leFrames++;
    for (let p = 0, i = 0; p < total; p++, i += 4) {
      comp.leAccR[p] += oData[i];
      comp.leAccG![p] += oData[i + 1];
      comp.leAccB![p] += oData[i + 2];
      oData[i] = comp.leAccR[p] / comp.leFrames;
      oData[i + 1] = comp.leAccG![p] / comp.leFrames;
      oData[i + 2] = comp.leAccB![p] / comp.leFrames;
    }

    const elapsed = now - comp.leStart;
    if (onLongExpProgress) onLongExpProgress(elapsed, comp.leDurationMs, comp.leFrames);
    if (P.longExposure.duration !== 'bulb' && elapsed >= comp.leDurationMs) {
      onLongExpComplete();
    }
  }

  const quickPortrait = P.focusMode === 'portrait';
  const quickTilt = P.focusMode === 'tilt';
  const needDepthPass = P.portraitBlur.on || quickPortrait || P.bokeh.on || P.miniature.on || P.tiltShift.on || quickTilt;

  if (needDepthPass) {
    const rArr = new Float32Array(total);
    const gArr = new Float32Array(total);
    const bArr = new Float32Array(total);
    for (let p = 0, i = 0; p < total; p++, i += 4) {
      rArr[p] = oData[i];
      gArr[p] = oData[i + 1];
      bArr[p] = oData[i + 2];
    }
    const maxBlurRad = Math.max(
      P.portraitBlur.on || quickPortrait ? Math.round(((P.portraitBlur.on ? P.portraitBlur.blur : 72) / 100) * 14) : 0,
      P.bokeh.on ? Math.round((P.bokeh.size / 38) * 12) : 0,
      P.miniature.on ? Math.round((P.miniature.blur / 100) * 14) : 0,
      P.tiltShift.on || quickTilt ? Math.round(((P.tiltShift.on ? P.tiltShift.blur : 66) / 100) * 14) : 0,
      4
    );
    const rb = computeSeparableBoxBlur(rArr, workW, workH, maxBlurRad);
    const gb = computeSeparableBoxBlur(gArr, workW, workH, maxBlurRad);
    const bb = computeSeparableBoxBlur(bArr, workW, workH, maxBlurRad);

    const subjMask =
      P.portraitBlur.on || quickPortrait || P.bokeh.on
        ? computeSubjectMask(oData, workW, workH, P.focusPoint, P.portraitBlur.radius)
        : null;

    for (let y = 0; y < workH; y++) {
      const v = y / workH;
      for (let x = 0; x < workW; x++) {
        const u = x / workW;
        const p = y * workW + x;
        const i = p * 4;

        let blurWeight = 0;
        if ((P.portraitBlur.on || quickPortrait || P.bokeh.on) && subjMask) {
          const bgFactor = 1 - subjMask[p];
          const portAmt = P.portraitBlur.on ? P.portraitBlur.blur / 100 : quickPortrait ? 0.78 : 0.68;
          blurWeight = Math.max(blurWeight, bgFactor * portAmt);
        }
        if (P.miniature.on) {
          const coord = P.miniature.orient === 'horizontal' ? v : u;
          const dist = Math.abs(coord - P.miniature.pos / 100);
          const halfW = (P.miniature.width / 100) * 0.5;
          const soft = Math.max(0.03, (P.miniature.softness / 100) * 0.35);
          const t = Math.max(0, Math.min(1, (dist - halfW) / soft));
          blurWeight = Math.max(blurWeight, t * (P.miniature.blur / 100));
        }
        if (P.tiltShift.on || quickTilt) {
          const tx = quickTilt ? P.focusPoint.x : P.tiltShift.x / 100;
          const ty = quickTilt ? P.focusPoint.y : P.tiltShift.y / 100;
          const dist = P.tiltShift.mode === 'radial' ? Math.hypot(u - tx, v - ty) : Math.abs(v - ty);
          const area = (P.tiltShift.area / 100) * 0.45;
          const trans = Math.max(0.03, (P.tiltShift.trans / 100) * 0.38);
          const t = Math.max(0, Math.min(1, (dist - area) / trans));
          blurWeight = Math.max(blurWeight, t * ((P.tiltShift.on ? P.tiltShift.blur : 65) / 100));
        }

        let r = rArr[p] * (1 - blurWeight) + rb[p] * blurWeight;
        let g = gArr[p] * (1 - blurWeight) + gb[p] * blurWeight;
        let b = bArr[p] * (1 - blurWeight) + bb[p] * blurWeight;

        if (P.miniature.on || quickTilt) {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          r = (lum + (r - lum) * 1.24 - 128) * 1.08 + 128;
          g = (lum + (g - lum) * 1.24 - 128) * 1.08 + 128;
          b = (lum + (b - lum) * 1.24 - 128) * 1.08 + 128;
        }

        oData[i] = r < 0 ? 0 : r > 255 ? 255 : r;
        oData[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        oData[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      }
    }
  }
}

export function renderAsciiAndBrailleModes(
  ctx: CanvasRenderingContext2D,
  workCanvas: HTMLCanvasElement,
  w: number,
  h: number,
  mode: string,
  density: number,
  contrast: number,
  noiseGate: number
) {
  const workW = workCanvas.width;
  const workH = workCanvas.height;
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!workCtx) return { cols: 0, rows: 0 };
  const img = workCtx.getImageData(0, 0, workW, workH).data;

  const charAspect = 0.56;
  const cols = Math.max(40, Math.min(180, density));
  const cellW = w / cols;
  const cellH = cellW / charAspect;
  const rows = Math.max(20, Math.floor(h / cellH));
  const actualCellH = h / rows;

  if (mode === 'braille') {
    ctx.fillStyle = '#07090e';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e8e2d5';
    const fontSize = Math.max(7, Math.floor(actualCellH * 0.96));
    ctx.font = `${fontSize}px "IBM Plex Mono", "Courier New", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const dotBits = [
      [0, 0, 0x01],
      [0, 1, 0x02],
      [0, 2, 0x04],
      [0, 3, 0x40],
      [1, 0, 0x08],
      [1, 1, 0x10],
      [1, 2, 0x20],
      [1, 3, 0x80],
    ];
    for (let r = 0; r < rows; r++) {
      let line = '';
      for (let c = 0; c < cols; c++) {
        let mask = 0;
        for (let d = 0; d < 8; d++) {
          const [dx, dy, bit] = dotBits[d];
          const sx = Math.min(workW - 1, Math.floor(((c + (dx + 0.5) * 0.5) / cols) * workW));
          const sy = Math.min(workH - 1, Math.floor(((r + (dy + 0.5) * 0.25) / rows) * workH));
          const i = (sy * workW + sx) * 4;
          const lum = (0.2126 * img[i] + 0.7152 * img[i + 1] + 0.0722 * img[i + 2]) / 255;
          const adj = Math.max(0, (lum - noiseGate) * contrast);
          const thresh = 0.28 + (BAYER_4X4[(r * 4 + dy) & 3][(c * 2 + dx) & 3] / 16) * 0.44;
          if (adj > thresh) mask |= bit;
        }
        line += String.fromCharCode(0x2800 + mask);
      }
      ctx.fillText(line, 0, r * actualCellH);
    }
    return { cols, rows };
  }

  const grid = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const sy0 = Math.min(workH - 1, Math.floor(((r + 0.25) / rows) * workH));
    const sy1 = Math.min(workH - 1, Math.floor(((r + 0.75) / rows) * workH));
    for (let c = 0; c < cols; c++) {
      const sx0 = Math.min(workW - 1, Math.floor(((c + 0.25) / cols) * workW));
      const sx1 = Math.min(workW - 1, Math.floor(((c + 0.75) / cols) * workW));
      const i00 = (sy0 * workW + sx0) * 4;
      const i10 = (sy0 * workW + sx1) * 4;
      const i01 = (sy1 * workW + sx0) * 4;
      const i11 = (sy1 * workW + sx1) * 4;
      const l00 = 0.2126 * img[i00] + 0.7152 * img[i00 + 1] + 0.0722 * img[i00 + 2];
      const l10 = 0.2126 * img[i10] + 0.7152 * img[i10 + 1] + 0.0722 * img[i10 + 2];
      const l01 = 0.2126 * img[i01] + 0.7152 * img[i01 + 1] + 0.0722 * img[i01 + 2];
      const l11 = 0.2126 * img[i11] + 0.7152 * img[i11 + 1] + 0.0722 * img[i11 + 2];
      grid[r * cols + c] = (l00 + l10 + l01 + l11) / (4 * 255);
    }
  }

  const smooth = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const rm = Math.max(0, r - 1);
    const rp = Math.min(rows - 1, r + 1);
    for (let c = 0; c < cols; c++) {
      const cm = Math.max(0, c - 1);
      const cp = Math.min(cols - 1, c + 1);
      smooth[r * cols + c] =
        (grid[rm * cols + cm] +
          grid[rm * cols + c] * 2 +
          grid[rm * cols + cp] +
          grid[r * cols + cm] * 2 +
          grid[r * cols + c] * 4 +
          grid[r * cols + cp] * 2 +
          grid[rp * cols + cm] +
          grid[rp * cols + c] * 2 +
          grid[rp * cols + cp]) /
        16;
    }
  }

  let bgColor = '#0b0a09';
  let fgColor = '#ede7da';
  let isInvert = false;
  if (mode === 'phosphor') {
    bgColor = '#020b05';
    fgColor = '#34d399';
  } else if (mode === 'amber') {
    bgColor = '#0d0702';
    fgColor = '#fbbf24';
  } else if (mode === 'invert') {
    bgColor = '#f4f1ea';
    fgColor = '#18181b';
    isInvert = true;
  }

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, w, h);
  const fontSize = Math.max(6, Math.floor(actualCellH * 0.96));
  ctx.font = `bold ${fontSize}px "IBM Plex Mono", "Courier New", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = fgColor;

  const rampLen = ASCII_RAMP.length - 1;
  for (let r = 0; r < rows; r++) {
    let line = '';
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      let v = smooth[rowOff + c];
      if (isInvert) v = 1 - v;
      v = Math.max(0, Math.min(1, ((v - noiseGate) / Math.max(0.1, 1 - noiseGate)) * contrast));
      line += ASCII_RAMP[Math.min(rampLen, Math.floor(v * rampLen))];
    }
    ctx.fillText(line, 0, r * actualCellH);
  }
  return { cols, rows };
}

function clampByte(v: number, min = 0, max = 255): number {
  return v < min ? min : v > max ? max : v;
}

function scaledPx(w: number, ratio: number, fullMin: number): number {
  return w < 120 ? Math.max(5, Math.round(w * ratio)) : Math.max(fullMin, Math.round(w * ratio));
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function renderVisualModes(
  ctx: CanvasRenderingContext2D,
  workCanvas: HTMLCanvasElement,
  fxCanvas: HTMLCanvasElement,
  effCanvas: HTMLCanvasElement,
  w: number,
  h: number,
  mode: string,
  now: number,
  focusPoint: { x: number; y: number },
  onHushStep?: (step: number) => void
) {
  const workW = workCanvas.width;
  const workH = workCanvas.height;
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  const fxCtx = fxCanvas.getContext('2d', { willReadFrequently: true });
  const effCtx = effCanvas.getContext('2d', { willReadFrequently: true });
  if (!workCtx || !fxCtx || !effCtx) return;

  if (mode === 'dreamy_pastel_haze') {
    const amount = 0.65;
    const src = workCtx.getImageData(0, 0, workW, workH).data;
    const total = workW * workH;
    const rArr = new Float32Array(total);
    const gArr = new Float32Array(total);
    const bArr = new Float32Array(total);
    for (let i = 0, p = 0; i < src.length; i += 4, p++) {
      rArr[p] = src[i];
      gArr[p] = src[i + 1];
      bArr[p] = src[i + 2];
    }
    const radius = Math.max(2, Math.round(Math.min(workW, workH) * 0.025));
    const rb = computeSeparableBoxBlur(rArr, workW, workH, radius);
    const gb = computeSeparableBoxBlur(gArr, workW, workH, radius);
    const bb = computeSeparableBoxBlur(bArr, workW, workH, radius);
    const out = fxCtx.createImageData(workW, workH);
    const od = out.data;
    const blend = amount * 0.6;
    const veil = amount * 0.22;
    for (let p = 0; p < total; p++) {
      const dst = p * 4;
      // Original + soft blur blend
      let r = rArr[p] * (1 - blend) + rb[p] * blend;
      let g = gArr[p] * (1 - blend) + gb[p] * blend;
      let b = bArr[p] * (1 - blend) + bb[p] * blend;
      // Screen blend with #f6f3ec (246, 243, 236) at veil alpha
      r = 255 - ((255 - r) * (255 - 246 * veil)) / 255;
      g = 255 - ((255 - g) * (255 - 243 * veil)) / 255;
      b = 255 - ((255 - b) * (255 - 236 * veil)) / 255;
      // Lifted pastel haze contrast curve
      od[dst] = clampByte(14 + (r - 128) * 0.84 + 128);
      od[dst + 1] = clampByte(14 + (g - 128) * 0.84 + 128);
      od[dst + 2] = clampByte(16 + (b - 128) * 0.84 + 128);
      od[dst + 3] = 255;
    }
    fxCtx.putImageData(out, 0, 0);
    ctx.drawImage(fxCanvas, 0, 0, w, h);
    return;
  }

  if (mode === 'radial_zoom_blur' || mode === 'radial_vignette_blur') {
    const isVig = mode === 'radial_vignette_blur';
    const strength = isVig ? 0.12 : 0.08;
    const steps = isVig ? 12 : 10;
    const fx = focusPoint.x;
    const fy = focusPoint.y;
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(workCanvas, 0, 0, w, h);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const scale = 1 + t * strength;
      const nw = w * scale;
      const nh = h * scale;
      const nx = (w - nw) * fx;
      const ny = (h - nh) * fy;
      ctx.globalAlpha = (1 - t * 0.65) * (0.28 / Math.sqrt(steps));
      ctx.drawImage(workCanvas, nx, ny, nw, nh);
    }
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = '#f5e8c8';
    ctx.fillRect(0, 0, w, h);
    if (isVig) {
      ctx.globalAlpha = 1;
      const cx = w * fx;
      const cy = h * fy;
      const outerR = Math.max(
        Math.hypot(cx, cy),
        Math.hypot(w - cx, cy),
        Math.hypot(cx, h - cy),
        Math.hypot(w - cx, h - cy)
      );
      const grad = ctx.createRadialGradient(cx, cy, outerR * 0.22, cx, cy, outerR * 0.85);
      grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.45)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0.98)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
    return;
  }

  if (mode === 'shutter_drag') {
    const src = workCtx.getImageData(0, 0, workW, workH).data;
    const total = workW * workH;
    const rArr = new Float32Array(total);
    const gArr = new Float32Array(total);
    const bArr = new Float32Array(total);
    for (let i = 0, p = 0; i < src.length; i += 4, p++) {
      rArr[p] = src[i];
      gArr[p] = src[i + 1];
      bArr[p] = src[i + 2];
    }
    const streakRad = Math.max(1, Math.round(Math.min(workW, workH) * 0.012));
    const rb = computeSeparableBoxBlur(rArr, workW, workH, streakRad);
    const gb = computeSeparableBoxBlur(gArr, workW, workH, streakRad);
    const bb = computeSeparableBoxBlur(bArr, workW, workH, streakRad);

    const baseOut = fxCtx.createImageData(workW, workH);
    const od = baseOut.data;
    const tick = Math.floor(now / 55);
    const fx = focusPoint.x;
    const fy = focusPoint.y;
    const aspect = Math.min(1.25, Math.max(0.8, workW / Math.max(1, workH)));

    for (let y = 0; y < workH; y++) {
      const v = y / workH;
      for (let x = 0; x < workW; x++) {
        const u = x / workW;
        const p = y * workW + x;
        const dst = p * 4;
        const dist = Math.hypot((u - fx) * aspect, v - fy);
        const focusFreeze = Math.max(0, Math.min(1, 1 - (dist - 0.12) / 0.28));

        let r = rArr[p];
        let g = gArr[p];
        let b = bArr[p];
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const t = lum / 255;

        // Wong Kar-wai nightlife cinema grade: cool emerald-teal shadows + warm flash-lit highlights
        r = r * (0.86 + t * 0.28 + focusFreeze * 0.08) + t * 14;
        g = g * (0.98 + (1 - t) * 0.09) + (1 - t) * 14;
        b = b * (1.06 - t * 0.14) + (1 - t) * 18;

        // Subtle highlight halation & peripheral drag soften outside focused subject
        const bloom = Math.max(0, (lum - 165) / 90) * 0.42;
        const smear = (1 - focusFreeze) * 0.34;
        r = r * (1 - smear) + rb[p] * smear + bloom * 56;
        g = g * (1 - smear) + gb[p] * smear + bloom * 48;
        b = b * (1 - smear) + bb[p] * smear + bloom * 34;

        // Fine high-ISO film grain
        const grain = ((((x * 73856093) ^ (y * 19349663) ^ (tick * 83492791)) & 255) / 255 - 0.5) * 20;
        od[dst] = clampByte((r - 128) * 1.12 + 128 + grain);
        od[dst + 1] = clampByte((g - 128) * 1.1 + 128 + grain * 0.9);
        od[dst + 2] = clampByte((b - 128) * 1.12 + 128 + grain);
        od[dst + 3] = 255;
      }
    }
    fxCtx.putImageData(baseOut, 0, 0);

    // Prepare soft-smeared ghost buffer in effCanvas
    const ghostOut = effCtx.createImageData(workW, workH);
    const gd = ghostOut.data;
    for (let p = 0; p < total; p++) {
      const dst = p * 4;
      const lum = 0.2126 * rb[p] + 0.7152 * gb[p] + 0.0722 * bb[p];
      const hiBoost = lum > 140 ? 1.28 : 0.85;
      gd[dst] = clampByte(rb[p] * 0.96 * hiBoost);
      gd[dst + 1] = clampByte(gb[p] * 1.06 * hiBoost);
      gd[dst + 2] = clampByte(bb[p] * 0.98 * hiBoost);
      gd[dst + 3] = 255;
    }
    effCanvas.width = workW;
    effCanvas.height = workH;
    effCtx.putImageData(ghostOut, 0, 0);

    // Base graded exposure
    ctx.save();
    ctx.drawImage(fxCanvas, 0, 0, w, h);

    // Multi-exposure handheld shutter-drag echoes (gentle twist + lateral streak)
    const phase = now * 0.0018;
    const sweep = Math.min(w, h) * 0.032;
    const echoes = [
      { dx: -sweep * 1.15 + Math.sin(phase) * (w * 0.008), dy: sweep * 0.42, rot: -0.028, alpha: 0.34, comp: 'screen' as GlobalCompositeOperation },
      { dx: -sweep * 2.1 + Math.cos(phase * 0.8) * (w * 0.01), dy: sweep * 0.85, rot: -0.052, alpha: 0.22, comp: 'lighter' as GlobalCompositeOperation },
      { dx: sweep * 0.85, dy: -sweep * 0.35, rot: 0.022, alpha: 0.26, comp: 'screen' as GlobalCompositeOperation },
    ];
    for (const ec of echoes) {
      ctx.save();
      ctx.globalCompositeOperation = ec.comp;
      ctx.globalAlpha = ec.alpha;
      ctx.translate(w * fx + ec.dx, h * fy + ec.dy);
      ctx.rotate(ec.rot);
      ctx.drawImage(effCanvas, -w * fx, -h * fy, w, h);
      ctx.restore();
    }

    // Rear-curtain flash freeze clip: restore crisp sharp focal zone on top of ghost trails
    const freezeR = Math.min(w, h) * 0.24;
    ctx.save();
    ctx.beginPath();
    ctx.arc(w * fx, h * fy, freezeR, 0, Math.PI * 2);
    ctx.clip();
    ctx.globalAlpha = 0.72;
    ctx.drawImage(fxCanvas, 0, 0, w, h);
    ctx.restore();

    // Subtle flash-falloff vignette
    const vigR = Math.max(
      Math.hypot(w * fx, h * fy),
      Math.hypot(w * (1 - fx), h * fy),
      Math.hypot(w * fx, h * (1 - fy)),
      Math.hypot(w * (1 - fx), h * (1 - fy))
    );
    const vig = ctx.createRadialGradient(w * fx, h * fy, vigR * 0.22, w * fx, h * fy, vigR * 0.94);
    vig.addColorStop(0, 'rgba(255, 244, 222, 0.06)');
    vig.addColorStop(0.65, 'rgba(6, 18, 16, 0.14)');
    vig.addColorStop(1, 'rgba(3, 8, 9, 0.56)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    return;
  }

  if (mode === 'soft_grain_time_feel') {
    const src = workCtx.getImageData(0, 0, workW, workH).data;
    const total = workW * workH;
    const rArr = new Float32Array(total);
    const gArr = new Float32Array(total);
    const bArr = new Float32Array(total);
    for (let i = 0, p = 0; i < src.length; i += 4, p++) {
      rArr[p] = src[i];
      gArr[p] = src[i + 1];
      bArr[p] = src[i + 2];
    }
    const radius = Math.max(1, Math.round(Math.min(workW, workH) * 0.004));
    const rb = computeSeparableBoxBlur(rArr, workW, workH, radius);
    const gb = computeSeparableBoxBlur(gArr, workW, workH, radius);
    const bb = computeSeparableBoxBlur(bArr, workW, workH, radius);
    const out = fxCtx.createImageData(workW, workH);
    const od = out.data;
    const tick = Math.floor(now / 65);
    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const p = y * workW + x;
        const dst = p * 4;
        const grain = (((((x * 73856093) ^ (y * 19349663) ^ (tick * 83492791)) & 255) / 255) - 0.5) * 16;
        od[dst] = clampByte(rArr[p] * 0.65 + rb[p] * 0.35 + grain);
        od[dst + 1] = clampByte(gArr[p] * 0.65 + gb[p] * 0.35 + grain);
        od[dst + 2] = clampByte(bArr[p] * 0.65 + bb[p] * 0.35 + grain);
        od[dst + 3] = 255;
      }
    }
    fxCtx.putImageData(out, 0, 0);
    ctx.drawImage(fxCanvas, 0, 0, w, h);

    const nowDate = new Date();
    const timeStr = nowDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
    const label = `Just ${timeStr} feel✨`;
    const fontSize = scaledPx(w, 0.036, 13);
    ctx.save();
    ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = w < 120 ? 2 : 5;
    ctx.fillText(label, w * 0.04, h * 0.56);
    ctx.restore();
    return;
  }

  if (mode === 'rounded_life_at_card') {
    const src = workCtx.getImageData(0, 0, workW, workH).data;
    const out = fxCtx.createImageData(workW, workH);
    const od = out.data;
    for (let i = 0; i < src.length; i += 4) {
      od[i] = clampByte(26 + src[i] * 0.86);
      od[i + 1] = clampByte(21 + src[i + 1] * 0.80);
      od[i + 2] = clampByte(18 + src[i + 2] * 0.70);
      od[i + 3] = 255;
    }
    fxCtx.putImageData(out, 0, 0);

    const nowDate = new Date();
    const timeStr = nowDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
    const dayStr = nowDate.toLocaleDateString([], { weekday: 'long' });
    const captionText = `life at ${timeStr}🤍🤞`;

    ctx.save();
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, w, h);

    const padX = w * 0.03;
    const topPad = h * 0.13;
    const botPad = h * 0.13;
    const cardW = w - padX * 2;
    const cardH = Math.max(w < 120 ? 20 : 40, h - topPad - botPad);
    const radius = Math.min(cardW, cardH) * 0.14;

    ctx.save();
    roundRectPath(ctx, padX, topPad, cardW, cardH, radius);
    ctx.clip();
    ctx.drawImage(fxCanvas, padX, topPad, cardW, cardH);
    ctx.restore();

    const headerSize = scaledPx(w, 0.048, 15);
    ctx.font = `500 ${headerSize}px "Comic Sans MS", "Bradley Hand", cursive, sans-serif`;
    ctx.fillStyle = '#f2f2f2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`it's ${timeStr}`, w * 0.5, topPad * 0.55);

    const capSize = scaledPx(w, 0.052, 16);
    ctx.font = `700 ${capSize}px "Trebuchet MS", sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = w < 120 ? 2 : 6;
    ctx.fillText(captionText, w * 0.5, topPad + cardH * 0.58);
    ctx.shadowBlur = 0;

    const daySize = scaledPx(w, 0.072, 20);
    ctx.font = `italic 600 ${daySize}px "Brush Script MT", "Segoe Script", cursive`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(dayStr, w * 0.5, h - botPad * 0.48);
    ctx.restore();
    return;
  }

  if (mode === 'rounded_portrait_time') {
    const src = workCtx.getImageData(0, 0, workW, workH).data;
    const out = fxCtx.createImageData(workW, workH);
    const od = out.data;
    for (let i = 0; i < src.length; i += 4) {
      od[i] = clampByte((src[i] * 1.12 + 8 - 128) * 1.08 + 128);
      od[i + 1] = clampByte((src[i + 1] * 1.01 + 2 - 128) * 1.05 + 128);
      od[i + 2] = clampByte((src[i + 2] * 0.78 - 6 - 128) * 1.05 + 128);
      od[i + 3] = 255;
    }
    fxCtx.putImageData(out, 0, 0);

    const nowDate = new Date();
    const timeStr = nowDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();

    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    const marginX = w * 0.05;
    const marginY = h * 0.13;
    const rw = w - marginX * 2;
    const rh = Math.max(w < 120 ? 20 : 40, h - marginY * 2);
    const rad = Math.min(rw, rh) * 0.24;

    ctx.save();
    roundRectPath(ctx, marginX, marginY, rw, rh, rad);
    ctx.clip();
    ctx.drawImage(fxCanvas, marginX, marginY, rw, rh);

    const fontSize = scaledPx(w, 0.042, 14);
    ctx.font = `500 ${fontSize}px "Trebuchet MS", sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = w < 120 ? 2 : 5;
    ctx.fillText(timeStr, w * 0.5, marginY + rh * 0.025);
    ctx.restore();
    ctx.restore();
    return;
  }

  if (mode === 'grunge_frame_stamp') {
    const nowDate = new Date();
    const topText = nowDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const bottomText = nowDate.toLocaleDateString([], { weekday: 'long' }).toUpperCase();

    ctx.save();
    ctx.fillStyle = '#040404';
    ctx.fillRect(0, 0, w, h);

    const borderX = w * 0.14;
    const topH = h * 0.17;
    const botH = h * 0.17;
    const innerW = w - borderX * 2;
    const innerH = Math.max(w < 120 ? 20 : 40, h - topH - botH);

    ctx.drawImage(workCanvas, borderX, topH, innerW, innerH);

    const fontSize = scaledPx(w, 0.056, 18);
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${fontSize}px Impact, "Arial Black", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(topText, borderX + innerW * 0.04, topH * 0.65);

    ctx.textAlign = 'right';
    const bx = borderX + innerW * 0.96;
    const by = h - botH * 0.55;
    ctx.fillText(bottomText, bx, by);
    ctx.globalAlpha = 0.45;
    ctx.fillText(bottomText, bx + (w < 120 ? 0.5 : 1.5), by + (w < 120 ? 0.5 : 2));
    ctx.restore();
    return;
  }

  if (mode === 'torn_mono_strip') {
    const src = workCtx.getImageData(0, 0, workW, workH).data;
    const out = fxCtx.createImageData(workW, workH);
    const od = out.data;
    for (let i = 0; i < src.length; i += 4) {
      const gray = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
      const contrasted = clampByte((gray - 128) * 1.08 + 128);
      od[i] = contrasted;
      od[i + 1] = contrasted;
      od[i + 2] = contrasted;
      od[i + 3] = 255;
    }
    fxCtx.putImageData(out, 0, 0);

    const bandX = w * 0.11;
    const bandW = w * 0.78;
    const bandH = Math.max(w < 120 ? 18 : 80, h * 0.26);
    const bandY = h * 0.34;

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const step = Math.max(4, Math.round(bandW / 44));
    ctx.beginPath();
    for (let x = 0; x <= bandW; x += step) {
      const jitterTop = (Math.sin(x * 0.13) * 5 + Math.cos(x * 0.37) * 3) * (w < 120 ? 0.35 : 1);
      const py = bandY + jitterTop;
      if (x === 0) ctx.moveTo(bandX + x, py);
      else ctx.lineTo(bandX + x, py);
    }
    for (let x = bandW; x >= 0; x -= step) {
      const jitterBot = (Math.cos(x * 0.17) * 5 + Math.sin(x * 0.41) * 3) * (w < 120 ? 0.35 : 1);
      ctx.lineTo(bandX + x, bandY + bandH + jitterBot);
    }
    ctx.closePath();

    ctx.save();
    ctx.clip();
    ctx.drawImage(fxCanvas, bandX, bandY, bandW, bandH);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    const scanStep = w < 120 ? 2 : 3;
    for (let y = bandY; y < bandY + bandH; y += scanStep) {
      ctx.fillRect(bandX, y, bandW, 1);
    }
    const labelSize = scaledPx(bandW, 0.055, 14);
    ctx.font = `600 ${labelSize}px "Trebuchet MS", sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FIND FACE', bandX + bandW * 0.5, bandY + bandH * 0.62);
    ctx.restore();

    const emojiSize = scaledPx(w, 0.048, 16);
    ctx.font = `${emojiSize}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('👀💔🌙🖤💫✨', w * 0.5, bandY - (w < 120 ? 3 : 12));

    const capSize = scaledPx(w, 0.036, 13);
    ctx.font = `italic 500 ${capSize}px Georgia, "Times New Roman", serif`;
    ctx.fillStyle = '#181818';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText("Your eyes look fine, but they're not 👀💔", w * 0.5, bandY + bandH + (w < 120 ? 4 : 16));
    ctx.restore();
    return;
  }

  if (mode === 'lockscreen_overlay') {
    const nowDate = new Date();
    const timeStr = nowDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    const dateStr = nowDate.toLocaleDateString([], { weekday: 'long', month: 'long', day: '2-digit' });

    ctx.save();
    ctx.drawImage(workCanvas, 0, 0, w, h);

    const topGrad = ctx.createLinearGradient(0, 0, 0, h * 0.45);
    topGrad.addColorStop(0, 'rgba(0, 0, 0, 0.36)');
    topGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, w, h * 0.45);

    const cx = w * 0.5;
    const lockY = h * 0.165;
    const lockR = w < 120 ? Math.max(2, Math.round(w * 0.018)) : Math.max(6, Math.round(w * 0.016));

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = Math.max(1, w * 0.004);
    ctx.beginPath();
    ctx.arc(cx, lockY - lockR * 0.5, lockR * 0.65, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillRect(cx - lockR * 0.85, lockY - lockR * 0.45, lockR * 1.7, lockR * 1.35);

    const timeSize = scaledPx(w, 0.165, 32);
    ctx.font = `200 ${timeSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(timeStr, cx, lockY + timeSize * 0.62);

    const dateSize = scaledPx(w, 0.044, 14);
    ctx.font = `400 ${dateSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.fillText(dateStr, cx, lockY + timeSize * 1.25);
    ctx.restore();
    return;
  }

  if (mode === 'sketch') {
    const src = workCtx.getImageData(0, 0, workW, workH).data;
    const total = workW * workH;
    const gray = new Float32Array(total);
    const inv = new Float32Array(total);
    for (let i = 0, p = 0; i < src.length; i += 4, p++) {
      const g = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
      gray[p] = g;
      inv[p] = 255 - g;
    }
    const blurInv = computeSeparableBoxBlur(inv, workW, workH, Math.max(3, Math.round(workW * 0.022)));
    const out = fxCtx.createImageData(workW, workH);
    const od = out.data;
    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const p = y * workW + x;
        const b = blurInv[p];
        const g = gray[p];
        const dodge = b >= 254 ? 255 : Math.min(255, (g * 255) / (255 - b));
        const xm = Math.max(0, x - 1);
        const xp = Math.min(workW - 1, x + 1);
        const ym = Math.max(0, y - 1);
        const yp = Math.min(workH - 1, y + 1);
        const gx =
          -gray[ym * workW + xm] +
          gray[ym * workW + xp] -
          2 * gray[y * workW + xm] +
          2 * gray[y * workW + xp] -
          gray[yp * workW + xm] +
          gray[yp * workW + xp];
        const gy =
          -gray[ym * workW + xm] -
          2 * gray[ym * workW + x] -
          gray[ym * workW + xp] +
          gray[yp * workW + xm] +
          2 * gray[yp * workW + x] +
          gray[yp * workW + xp];
        const edge = Math.min(255, Math.hypot(gx, gy) * 0.42);
        const hatch = Math.sin((x * 0.78 + y * 0.62) * 1.8) * 14;
        const shadowDepth = g < 110 ? (110 - g) * 0.45 - hatch * 0.4 : 0;
        const tone = Math.max(18, Math.min(248, dodge - edge * 0.48 - shadowDepth));
        const dst = p * 4;
        od[dst] = Math.min(255, tone + 2);
        od[dst + 1] = Math.min(255, tone + 1);
        od[dst + 2] = Math.max(0, tone - 3);
        od[dst + 3] = 255;
      }
    }
    fxCtx.putImageData(out, 0, 0);
    ctx.drawImage(fxCanvas, 0, 0, w, h);
    return;
  }

  if (mode === 'chalkboard') {
    const src = workCtx.getImageData(0, 0, workW, workH).data;
    const total = workW * workH;
    const gray = new Float32Array(total);
    for (let i = 0, p = 0; i < src.length; i += 4, p++) {
      gray[p] = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
    }
    const out = fxCtx.createImageData(workW, workH);
    const od = out.data;
    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const p = y * workW + x;
        const xm = Math.max(0, x - 1);
        const xp = Math.min(workW - 1, x + 1);
        const ym = Math.max(0, y - 1);
        const yp = Math.min(workH - 1, y + 1);
        const edge = Math.min(
          255,
          Math.hypot(gray[y * workW + xp] - gray[y * workW + xm], gray[yp * workW + x] - gray[ym * workW + x]) * 1.45
        );
        const chalkStroke = Math.max(0, (gray[p] - 115) * 0.95) * (0.7 + 0.3 * Math.sin((x + y) * 1.3));
        const chalk = Math.min(
          245,
          edge + chalkStroke + (((x * 374761393 + y * 668265263) & 255) / 255) * 5
        );
        const dst = p * 4;
        od[dst] = Math.min(255, 22 + chalk * 0.92);
        od[dst + 1] = Math.min(255, 34 + chalk * 0.94);
        od[dst + 2] = Math.min(255, 30 + chalk * 0.9);
        od[dst + 3] = 255;
      }
    }
    fxCtx.putImageData(out, 0, 0);
    ctx.drawImage(fxCanvas, 0, 0, w, h);
    const trayH = Math.max(10, Math.round(h * 0.025));
    ctx.fillStyle = '#4a3222';
    ctx.fillRect(0, h - trayH, w, trayH);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(w * 0.24, h - trayH - 4, w * 0.07, 4);
    return;
  }

  if (mode === 'claymation') {
    const src = workCtx.getImageData(0, 0, workW, workH).data;
    const total = workW * workH;
    const rArr = new Float32Array(total);
    const gArr = new Float32Array(total);
    const bArr = new Float32Array(total);
    for (let i = 0, p = 0; i < src.length; i += 4, p++) {
      rArr[p] = src[i];
      gArr[p] = src[i + 1];
      bArr[p] = src[i + 2];
    }
    const rs = computeSeparableBoxBlur(rArr, workW, workH, 3);
    const gs = computeSeparableBoxBlur(gArr, workW, workH, 3);
    const bs = computeSeparableBoxBlur(bArr, workW, workH, 3);
    const out = fxCtx.createImageData(workW, workH);
    const od = out.data;
    const q = (v: number) => Math.round((v / 255) * 9) * (255 / 9);
    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const p = y * workW + x;
        const xp = Math.min(workW - 1, x + 2);
        const yp = Math.min(workH - 1, y + 2);
        const l0 = 0.299 * rs[p] + 0.587 * gs[p] + 0.114 * bs[p];
        const lx = 0.299 * rs[y * workW + xp] + 0.587 * gs[y * workW + xp] + 0.114 * bs[y * workW + xp];
        const ly = 0.299 * rs[yp * workW + x] + 0.587 * gs[yp * workW + x] + 0.114 * bs[yp * workW + x];
        const relief = ((l0 - lx) * 0.7 + (l0 - ly) * 0.7) * 0.65;
        const thumb = Math.sin(x * 0.65 + Math.sin(y * 0.25) * 2.2) * 3.5;
        const dst = p * 4;
        od[dst] = Math.max(0, Math.min(255, (q(rs[p]) * 0.65 + rs[p] * 0.35 + relief + thumb) * 1.05));
        od[dst + 1] = Math.max(0, Math.min(255, (q(gs[p]) * 0.65 + gs[p] * 0.35 + relief + thumb) * 1.01));
        od[dst + 2] = Math.max(0, Math.min(255, (q(bs[p]) * 0.65 + bs[p] * 0.35 + relief * 0.9 + thumb) * 0.94));
        od[dst + 3] = 255;
      }
    }
    fxCtx.putImageData(out, 0, 0);
    const stopStep = Math.floor(now / 83);
    ctx.drawImage(fxCanvas, Math.sin(stopStep * 12.9898) * 1.4, Math.cos(stopStep * 78.233) * 1.4, w, h);
    return;
  }

  if (mode === 'pixel_hush') {
    const hushStep = Math.floor(now / 125);
    if (onHushStep) onHushStep(hushStep);
    const pxCols = 76;
    const pxRows = Math.max(44, Math.round(pxCols * (h / w)));
    effCanvas.width = pxCols;
    effCanvas.height = pxRows;
    const pulse = hushStep % 2 === 0 ? 1.03 : 0.97;
    effCtx.drawImage(workCanvas, 0, 0, pxCols, pxRows);
    const pImg = effCtx.getImageData(0, 0, pxCols, pxRows);
    const pd = pImg.data;
    for (let i = 0; i < pd.length; i += 4) {
      const l = (0.299 * pd[i] + 0.587 * pd[i + 1] + 0.114 * pd[i + 2]) * pulse;
      if (l > 195) {
        pd[i] = 244;
        pd[i + 1] = 236;
        pd[i + 2] = 220;
      } else if (l > 140) {
        pd[i] = 198;
        pd[i + 1] = 174;
        pd[i + 2] = 142;
      } else if (l > 85) {
        pd[i] = 112;
        pd[i + 1] = 94;
        pd[i + 2] = 82;
      } else {
        pd[i] = 36;
        pd[i + 1] = 34;
        pd[i + 2] = 38;
      }
    }
    effCtx.putImageData(pImg, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(effCanvas, (hushStep % 2 === 0 ? 1 : -1) * 1.5, 0, w, h);
    ctx.restore();
    return;
  }

  if (mode === 'pixel16' || mode === 'ps1' || mode === 'gameboy' || mode === 'dither_noir') {
    const pxCols = mode === 'ps1' ? 144 : mode === 'dither_noir' ? 220 : 120;
    const pxRows = mode === 'ps1' ? 192 : Math.max(64, Math.round(pxCols * (h / w)));
    effCanvas.width = pxCols;
    effCanvas.height = pxRows;
    effCtx.drawImage(workCanvas, 0, 0, pxCols, pxRows);
    const img = effCtx.getImageData(0, 0, pxCols, pxRows);
    const d = img.data;
    if (mode === 'dither_noir') {
      const buf = new Float32Array(pxCols * pxRows);
      for (let i = 0, p = 0; i < d.length; i += 4, p++) {
        buf[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      }
      for (let y = 0; y < pxRows; y++) {
        for (let x = 0; x < pxCols; x++) {
          const p = y * pxCols + x;
          const oldP = buf[p];
          const newP = oldP >= 128 ? 255 : 0;
          const err = (oldP - newP) / 8;
          buf[p] = newP;
          if (x + 1 < pxCols) buf[p + 1] += err;
          if (x + 2 < pxCols) buf[p + 2] += err;
          if (y + 1 < pxRows) {
            if (x > 0) buf[p + pxCols - 1] += err;
            buf[p + pxCols] += err;
            if (x + 1 < pxCols) buf[p + pxCols + 1] += err;
          }
          if (y + 2 < pxRows) buf[p + pxCols * 2] += err;
          const i = p * 4;
          d[i] = newP ? 245 : 12;
          d[i + 1] = newP ? 242 : 14;
          d[i + 2] = newP ? 235 : 18;
        }
      }
    } else {
      const gbPal = [
        [15, 56, 15],
        [48, 98, 48],
        [139, 172, 15],
        [155, 188, 15],
      ];
      for (let y = 0; y < pxRows; y++) {
        for (let x = 0; x < pxCols; x++) {
          const i = (y * pxCols + x) * 4;
          const bayer = (BAYER_4X4[y & 3][x & 3] - 7.5) * 2.6;
          if (mode === 'gameboy') {
            const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] + bayer * 1.5;
            const idx = l < 64 ? 0 : l < 128 ? 1 : l < 192 ? 2 : 3;
            d[i] = gbPal[idx][0];
            d[i + 1] = gbPal[idx][1];
            d[i + 2] = gbPal[idx][2];
          } else {
            const step = mode === 'ps1' ? 16 : 8;
            d[i] = Math.max(0, Math.min(248, Math.round((d[i] + bayer) / step) * step));
            d[i + 1] = Math.max(0, Math.min(248, Math.round((d[i + 1] + bayer) / step) * step));
            d[i + 2] = Math.max(0, Math.min(248, Math.round((d[i + 2] + bayer) / step) * step));
          }
        }
      }
    }
    effCtx.putImageData(img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(effCanvas, 0, 0, w, h);
    ctx.restore();
    if (mode === 'ps1') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
      for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
      ctx.font = `bold ${Math.max(14, Math.round(h * 0.036))}px monospace`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#05070a';
      ctx.fillStyle = '#f8fafc';
      ctx.strokeText('4:55', w * 0.06, h * 0.11);
      ctx.fillText('4:55', w * 0.06, h * 0.11);
    }
    return;
  }

  if (mode === 'watercolor') {
    const src = workCtx.getImageData(0, 0, workW, workH).data;
    const total = workW * workH;
    const rArr = new Float32Array(total);
    const gArr = new Float32Array(total);
    const bArr = new Float32Array(total);
    for (let i = 0, p = 0; i < src.length; i += 4, p++) {
      rArr[p] = src[i];
      gArr[p] = src[i + 1];
      bArr[p] = src[i + 2];
    }
    const rb = computeSeparableBoxBlur(rArr, workW, workH, 4);
    const gb = computeSeparableBoxBlur(gArr, workW, workH, 4);
    const bb = computeSeparableBoxBlur(bArr, workW, workH, 4);
    const out = fxCtx.createImageData(workW, workH);
    const od = out.data;
    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const p = y * workW + x;
        const xp = Math.min(workW - 1, x + 1);
        const yp = Math.min(workH - 1, y + 1);
        const edge = Math.hypot(rb[p] - rb[y * workW + xp], rb[p] - rb[yp * workW + x]) * 0.45;
        const paper = Math.sin(x * 0.45) * Math.cos(y * 0.45) * 5;
        const dst = p * 4;
        od[dst] = Math.max(0, Math.min(255, Math.round(rb[p] / 28) * 28 * 0.55 + rb[p] * 0.45 - edge + paper + 8));
        od[dst + 1] = Math.max(0, Math.min(255, Math.round(gb[p] / 28) * 28 * 0.55 + gb[p] * 0.45 - edge + paper + 6));
        od[dst + 2] = Math.max(0, Math.min(255, Math.round(bb[p] / 28) * 28 * 0.55 + bb[p] * 0.45 - edge + paper + 4));
        od[dst + 3] = 255;
      }
    }
    fxCtx.putImageData(out, 0, 0);
    ctx.drawImage(fxCanvas, 0, 0, w, h);
    return;
  }

  if (mode === 'comic_book') {
    const src = workCtx.getImageData(0, 0, workW, workH).data;
    const total = workW * workH;
    const gray = new Float32Array(total);
    for (let i = 0, p = 0; i < src.length; i += 4, p++) {
      gray[p] = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
    }
    const out = fxCtx.createImageData(workW, workH);
    const od = out.data;
    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        const p = y * workW + x;
        const xm = Math.max(0, x - 1);
        const xp = Math.min(workW - 1, x + 1);
        const ym = Math.max(0, y - 1);
        const yp = Math.min(workH - 1, y + 1);
        const edge = Math.hypot(
          gray[y * workW + xp] - gray[y * workW + xm],
          gray[yp * workW + x] - gray[ym * workW + x]
        );
        const ink = edge > 34 ? 0.12 : 1.0;
        const dot = Math.sin(x * 1.4) * Math.sin(y * 1.4) * 18;
        const dst = p * 4;
        od[dst] = Math.max(0, Math.min(255, (Math.round(src[dst] / 52) * 52 + dot) * ink));
        od[dst + 1] = Math.max(0, Math.min(255, (Math.round(src[dst + 1] / 52) * 52 + dot) * ink));
        od[dst + 2] = Math.max(0, Math.min(255, (Math.round(src[dst + 2] / 52) * 52 + dot) * ink));
        od[dst + 3] = 255;
      }
    }
    fxCtx.putImageData(out, 0, 0);
    ctx.drawImage(fxCanvas, 0, 0, w, h);
    return;
  }

  if (mode === 'lens_blur' || mode === 'selective_blur') {
    const src = workCtx.getImageData(0, 0, workW, workH).data;
    const total = workW * workH;
    const rArr = new Float32Array(total);
    const gArr = new Float32Array(total);
    const bArr = new Float32Array(total);
    for (let i = 0, p = 0; i < src.length; i += 4, p++) {
      rArr[p] = src[i];
      gArr[p] = src[i + 1];
      bArr[p] = src[i + 2];
    }
    const rb = computeSeparableBoxBlur(rArr, workW, workH, 7);
    const gb = computeSeparableBoxBlur(gArr, workW, workH, 7);
    const bb = computeSeparableBoxBlur(bArr, workW, workH, 7);
    const out = fxCtx.createImageData(workW, workH);
    const od = out.data;
    const cx = focusPoint.x;
    const cy = focusPoint.y;
    const aspect = Math.min(1.25, Math.max(0.8, workW / Math.max(1, workH)));
    for (let y = 0; y < workH; y++) {
      const v = y / workH;
      for (let x = 0; x < workW; x++) {
        const u = x / workW;
        const p = y * workW + x;
        const dst = p * 4;
        const dist = mode === 'selective_blur' ? Math.abs(v - cy) * 1.65 : Math.hypot((u - cx) * aspect, v - cy);
        const t = Math.max(0, Math.min(1, (dist - 0.14) / 0.32));
        od[dst] = rArr[p] * (1 - t) + rb[p] * t;
        od[dst + 1] = gArr[p] * (1 - t) + gb[p] * t;
        od[dst + 2] = bArr[p] * (1 - t) + bb[p] * t;
        od[dst + 3] = 255;
      }
    }
    fxCtx.putImageData(out, 0, 0);
    ctx.drawImage(fxCanvas, 0, 0, w, h);
    return;
  }

  // Remaining tonal, analog, film & artistic modes
  const src = workCtx.getImageData(0, 0, workW, workH);
  const sd = src.data;
  const out = fxCtx.createImageData(workW, workH);
  const od = out.data;
  const tick = Math.floor(now / 45);

  for (let y = 0; y < workH; y++) {
    const v = y / workH;
    const trackBand =
      (mode === 'vhs87' || mode === 'vhs_wide') && Math.abs(((v + now * 0.00018) % 1) - 0.82) < 0.035;
    const shiftX = trackBand ? Math.round(Math.sin(y * 0.9 + now * 0.03) * 6) : 0;

    for (let x = 0; x < workW; x++) {
      const u = x / workW;
      const dst = (y * workW + x) * 4;
      const sx = Math.max(0, Math.min(workW - 1, x + shiftX));
      const sIdx = (y * workW + sx) * 4;
      let r = sd[sIdx];
      let g = sd[sIdx + 1];
      let b = sd[sIdx + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const grain = ((((x * 73856093) ^ (y * 19349663) ^ (tick * 83492791)) & 255) / 255) - 0.5;
      const distCenter = Math.hypot(u - 0.5, v - 0.5);

      switch (mode) {
        case 'vhs_wide':
        case 'vhs87': {
          const rx = Math.min(workW - 1, sx + 2);
          const bx = Math.max(0, sx - 2);
          r = sd[(y * workW + rx) * 4] * 1.05 + grain * 22;
          g = g * 0.98 + grain * 18;
          b = sd[(y * workW + bx) * 4 + 2] * 1.08 + grain * 24;
          if (y % 2 === 0) {
            r *= 0.88;
            g *= 0.88;
            b *= 0.88;
          }
          break;
        }
        case 'vhs_hifi': {
          const flick = 0.94 + 0.08 * Math.sin(now * 0.04 + y * 0.2);
          r = (r * 0.96 + 10 + grain * 26) * flick;
          g = (g * 0.98 + 8 + grain * 22) * flick;
          b = (b * 1.04 + 14 + grain * 28) * flick;
          break;
        }
        case 'original': {
          break;
        }
        case 'kodak_gold': {
          const t = lum / 255;
          r = r * 1.14 + 12 + t * 10 + grain * 14;
          g = g * 1.07 + 8 + grain * 12;
          b = b * 0.84 + 4 + grain * 12;
          break;
        }
        case 'kodak_portra': {
          r = r * 1.05 + 10 + grain * 10;
          g = g * 1.03 + 11 + grain * 9;
          b = b * 0.96 + 14 + grain * 10;
          break;
        }
        case 'kodachrome64': {
          const vig = Math.max(0.32, 1 - distCenter * 0.88);
          r = ((r - 128) * 1.24 + 132) * vig + grain * 16;
          g = ((g - 128) * 1.18 + 128) * vig + grain * 14;
          b = ((b - 128) * 1.14 + 122) * vig + grain * 14;
          break;
        }
        case 'cool_slate': {
          r = r * 0.88 + 4;
          g = g * 0.98 + 8;
          b = b * 1.16 + 16;
          break;
        }
        case 'super8': {
          const vig = Math.max(0.25, 1 - distCenter * 1.15);
          r = (r * 1.16 + 12 + grain * 30) * vig;
          g = (g * 1.04 + 6 + grain * 24) * vig;
          b = (b * 0.8 + grain * 20) * vig;
          break;
        }
        case 'polaroid_sx70': {
          r = r * 0.96 + 18 + grain * 14;
          g = g * 1.03 + 22 + grain * 14;
          b = b * 1.06 + 26 + grain * 16;
          break;
        }
        case 'polaroid79': {
          r = r * 1.05 + 16;
          g = g * 1.02 + 18;
          b = b * 0.92 + 24;
          break;
        }
        case 'disposable96':
        case 'disposable_cam': {
          const flash = Math.max(0.45, 1.18 - distCenter * 0.95);
          r = r * 1.04 * flash + grain * 18;
          g = g * 1.08 * flash + 8 + grain * 18;
          b = b * 0.94 * flash + 6 + grain * 18;
          break;
        }
        case 'cyberpunk': {
          const t = lum / 255;
          r = t < 0.45 ? 18 + t * 140 : 120 + (t - 0.45) * 245;
          g = 24 + Math.sin(t * Math.PI) * 195;
          b = 110 + (1 - Math.abs(t - 0.5)) * 145;
          break;
        }
        case 'blueprint82': {
          const t = lum / 255;
          r = 12 + t * 165;
          g = 48 + t * 185;
          b = 128 + t * 127;
          break;
        }
        case 'ccd_digicam': {
          r = (r - 128) * 1.16 + 130 + grain * 12;
          g = (g - 128) * 1.16 + 131 + grain * 12;
          b = (b - 128) * 1.18 + 136 + grain * 14;
          break;
        }
        case 'vintage': {
          r = r * 1.08 + 18;
          g = g * 0.98 + 14;
          b = b * 0.82 + 22;
          break;
        }
        case 'lomo': {
          const vig = Math.max(0.18, 1 - Math.pow(distCenter * 1.35, 2));
          r = ((r - 128) * 1.35 + 132) * vig;
          g = ((g - 128) * 1.28 + 128) * vig;
          b = ((b - 128) * 1.38 + 134) * vig;
          break;
        }
        case 'film_x': {
          r = (r - 128) * 1.24 + 130 + grain * 18;
          g = (g - 128) * 1.2 + 128 + grain * 16;
          b = (b - 128) * 1.15 + 124 + grain * 18;
          break;
        }
        case 'warm_analog': {
          r = r * 1.14 + 10;
          g = g * 1.04 + 4;
          b = b * 0.84;
          break;
        }
        case 'warmth':
        case 'golden_warmth':
        case 'vertical_name_script': {
          r = (r * 1.12 + 8 - 128) * 1.08 + 128;
          g = (g * 1.01 + 2 - 128) * 1.05 + 128;
          b = (b * 0.78 - 6 - 128) * 1.05 + 128;
          break;
        }
        case 'warm_matte_film': {
          const lift = 18;
          r = lift + r * 0.96 + 5;
          g = lift + g * 0.92 + 2;
          b = lift * 0.85 + b * 0.78 - 4;
          break;
        }
        case 'neon_shift_stamp': {
          const rn = r / 255;
          const gn = g / 255;
          const bn = b / 255;
          const ln = 0.299 * rn + 0.587 * gn + 0.114 * bn;
          r = (rn * 0.72 + (1 - gn) * 0.35 + (ln > 0.65 ? 0.12 : 0)) * 255;
          g = (gn * 1.18 + (bn > rn ? 0.14 : 0)) * 255;
          b = (bn * 0.85 + (rn > 0.55 ? 0.25 : 0)) * 255;
          break;
        }
        case 'film_grain': {
          r += grain * 36;
          g += grain * 36;
          b += grain * 36;
          break;
        }
        case 'light_leaks': {
          const leak = Math.max(0, 1 - Math.hypot(u - 0.12, v - 0.25) * 1.8);
          r += leak * 155;
          g += leak * 68;
          b += leak * 22;
          break;
        }
        case 'monochrome_film': {
          const bw = (lum - 128) * 1.28 + 128 + grain * 24;
          r = bw;
          g = bw;
          b = bw;
          break;
        }
        case 'cinematic_teal_amber': {
          const t = lum / 255;
          r = r * (0.85 + t * 0.35) + t * 18;
          g = g * 0.98 + (1 - t) * 10;
          b = b * (1.22 - t * 0.38) + (1 - t) * 24;
          break;
        }
        case 'black_and_white': {
          r = lum;
          g = lum;
          b = lum;
          break;
        }
        case 'noir':
        case 'locked_noir': {
          const vig = Math.max(0.22, 1 - distCenter * 1.05);
          const bw = ((lum - 128) * 1.48 + 120) * vig;
          r = bw;
          g = bw;
          b = bw;
          break;
        }
        case 'drama': {
          const c = (lum - 128) * 1.45 + 128;
          r = lum * 0.35 + ((r - 128) * 1.35 + 128) * 0.65;
          g = lum * 0.35 + ((g - 128) * 1.35 + 128) * 0.65;
          b = lum * 0.35 + ((b - 128) * 1.35 + 128) * 0.65;
          if (c < 40) {
            r *= 0.85;
            g *= 0.85;
            b *= 0.9;
          }
          break;
        }
        case 'clean_bright': {
          r = r * 1.12 + 16;
          g = g * 1.12 + 16;
          b = b * 1.12 + 18;
          break;
        }
        case 'colour_grading': {
          r = r * 1.06 + 8;
          g = g * 0.96 + 4;
          b = b * 1.12 + 12;
          break;
        }
        case 'split_toning': {
          const t = lum / 255;
          r += t * 26;
          g += t * 12;
          b += (1 - t) * 32;
          break;
        }
        case 'hdr_effect': {
          const t = lum / 255;
          const lift = (1 - t) * (1 - t) * 38;
          r = (r + lift - 128) * 1.24 + 128;
          g = (g + lift - 128) * 1.24 + 128;
          b = (b + lift - 128) * 1.24 + 128;
          break;
        }
        case 'tonal_contrast': {
          const tc = (lum - 128) * 1.38 + 128;
          const dL = tc - lum;
          r += dL;
          g += dL;
          b += dL;
          break;
        }
        case 'halation': {
          if (lum > 185) {
            r += (lum - 185) * 0.85;
            g += (lum - 185) * 0.22;
          }
          break;
        }
        case 'vignette': {
          const vig = Math.max(0.12, 1 - Math.pow(distCenter * 1.32, 2));
          r *= vig;
          g *= vig;
          b *= vig;
          break;
        }
        case 'grunge': {
          const scratch = Math.abs(Math.sin(x * 0.37 + Math.cos(y * 0.13) * 4)) > 0.985 ? -45 : 0;
          r = r * 0.92 + 12 + grain * 34 + scratch;
          g = g * 0.9 + 10 + grain * 34 + scratch;
          b = b * 0.82 + 6 + grain * 30 + scratch;
          break;
        }
        case 'dreamy_glow': {
          r = r * 1.08 + 18;
          g = g * 1.07 + 16;
          b = b * 1.1 + 22;
          break;
        }
        case 'double_exposure': {
          const gx2 = Math.max(0, Math.min(workW - 1, Math.round(x * 0.82 + workW * 0.09)));
          const gy2 = Math.max(0, Math.min(workH - 1, Math.round(y * 0.82 + workH * 0.05)));
          const gIdx = (gy2 * workW + gx2) * 4;
          r = Math.min(255, r * 0.72 + sd[gIdx] * 0.55);
          g = Math.min(255, g * 0.72 + sd[gIdx + 1] * 0.55);
          b = Math.min(255, b * 0.72 + sd[gIdx + 2] * 0.55);
          break;
        }
        case 'crt_cam': {
          const sub = x % 3;
          if (sub === 0) {
            r *= 1.18;
            g *= 0.88;
            b *= 0.88;
          } else if (sub === 1) {
            r *= 0.88;
            g *= 1.18;
            b *= 0.88;
          } else {
            r *= 0.88;
            g *= 0.88;
            b *= 1.18;
          }
          if (y % 2 === 0) {
            r *= 0.82;
            g *= 0.82;
            b *= 0.82;
          }
          break;
        }
        case 'thermal': {
          const t = lum / 255;
          if (t < 0.25) {
            r = 16;
            g = 12 + t * 240;
            b = 120 + t * 500;
          } else if (t < 0.5) {
            r = (t - 0.25) * 900;
            g = 72 + (t - 0.25) * 400;
            b = 245 - (t - 0.25) * 800;
          } else if (t < 0.75) {
            r = 240;
            g = 172 + (t - 0.5) * 320;
            b = 20;
          } else {
            r = 255;
            g = 252;
            b = 60 + (t - 0.75) * 780;
          }
          break;
        }
        case 'life_cinematic':
        case 'life_now': {
          r = r * 0.96 + 14;
          g = g * 0.98 + 15;
          b = b * 1.02 + 18;
          break;
        }
        default:
          break;
      }

      od[dst] = r < 0 ? 0 : r > 255 ? 255 : r;
      od[dst + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      od[dst + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      od[dst + 3] = 255;
    }
  }

  fxCtx.putImageData(out, 0, 0);
  ctx.drawImage(fxCanvas, 0, 0, w, h);

  if (mode === 'vhs_wide') {
    const barH = Math.round(h * 0.11);
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, w, barH);
    ctx.fillRect(0, h - barH, w, barH);
    ctx.fillStyle = '#e89b3c';
    ctx.font = `bold ${Math.max(11, Math.round(h * 0.026))}px "IBM Plex Mono", monospace`;
    ctx.fillText('PLAY   SP   0:14:22', w * 0.04, barH + 22);
  } else if (mode === 'camcorder_rec') {
    ctx.fillStyle = '#d94336';
    ctx.beginPath();
    ctx.arc(w * 0.06, h * 0.07, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = `bold ${Math.max(12, Math.round(h * 0.028))}px "IBM Plex Mono", monospace`;
    ctx.fillText('HI8', w * 0.085, h * 0.082);
    ctx.fillText('TC 00:04:18:09', w * 0.045, h * 0.94);
  } else if (mode === 'locked_noir') {
    ctx.fillStyle = '#d94336';
    ctx.font = `900 ${Math.max(22, Math.round(w * 0.09))}px Impact, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('LOCKED.', w * 0.5, h * 0.88);
    ctx.textAlign = 'left';
  } else if (mode === 'life_cinematic' || mode === 'life_now') {
    const txt = mode === 'life_cinematic' ? 'LIFE IN CINEMATIC' : `life at ${new Date().toTimeString().slice(0, 5)}`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.font = `italic ${Math.max(14, Math.round(w * 0.042))}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText(txt, w * 0.5, h * 0.86);
    ctx.textAlign = 'left';
  } else if (mode === 'polaroid79' || mode === 'polaroid_sx70') {
    const b = Math.round(w * 0.045);
    ctx.strokeStyle = mode === 'polaroid_sx70' ? '#ece8dd' : '#f4f1ea';
    ctx.lineWidth = b * 2;
    ctx.strokeRect(0, 0, w, h);
    ctx.fillStyle = mode === 'polaroid_sx70' ? '#ece8dd' : '#f4f1ea';
    ctx.fillRect(0, h - Math.round(h * 0.13), w, Math.round(h * 0.13));
  } else if (mode === 'frames') {
    const b = Math.max(10, Math.round(w * 0.03));
    ctx.strokeStyle = '#f4efe6';
    ctx.lineWidth = b * 2;
    ctx.strokeRect(0, 0, w, h);
    ctx.strokeStyle = '#141311';
    ctx.lineWidth = 2;
    ctx.strokeRect(b, b, w - b * 2, h - b * 2);
  } else if (mode === 'text_effects') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.font = `700 ${Math.max(16, Math.round(w * 0.048))}px "Archivo", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('PORTRAIT STUDY 35MM', w * 0.5, h * 0.9);
    ctx.textAlign = 'left';
  } else if (mode === 'neon_shift_stamp') {
    const nowDate = new Date();
    const timeStr = nowDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = nowDate
      .toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })
      .toUpperCase();
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const timeSize = scaledPx(w, 0.082, 20);
    const dateSize = scaledPx(w, 0.044, 14);
    const topY = h * 0.21;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = w < 120 ? 3 : 8;
    ctx.shadowOffsetY = w < 120 ? 1 : 2;
    ctx.font = `600 ${timeSize}px Georgia, "Times New Roman", serif`;
    ctx.fillStyle = '#e6a817';
    ctx.fillText(timeStr, w * 0.5, topY);
    ctx.shadowBlur = w < 120 ? 2 : 4;
    ctx.font = `800 ${dateSize}px "Arial Black", Impact, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(dateStr, w * 0.5, topY + timeSize * 0.92);
    ctx.restore();
  } else if (mode === 'vertical_name_script') {
    const nowDate = new Date();
    const tagText = 'NEHAN';
    const dayText = nowDate.toLocaleDateString([], { weekday: 'long' });
    const timeText = nowDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    ctx.save();
    const baseX = w * 0.14;
    const baseY = h * 0.78;
    const tagSize = scaledPx(w, 0.036, 13);
    ctx.font = `700 ${tagSize}px "Courier New", monospace`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < tagText.length; c++) {
      ctx.fillText(tagText[c], baseX - tagSize * 0.9, baseY - (tagText.length - 1 - c) * (tagSize * 1.05));
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = Math.max(1, w * 0.004);
    ctx.beginPath();
    ctx.moveTo(baseX, baseY - tagText.length * tagSize * 1.05);
    ctx.lineTo(baseX, baseY + tagSize * 0.8);
    ctx.stroke();
    const scriptSize = scaledPx(w, 0.068, 20);
    ctx.textAlign = 'left';
    ctx.font = `italic 600 ${scriptSize}px "Brush Script MT", "Segoe Script", cursive`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(dayText, baseX + tagSize * 0.8, baseY - tagSize * 0.45);
    const subSize = scaledPx(w, 0.036, 12);
    ctx.font = `600 ${subSize}px "Trebuchet MS", sans-serif`;
    ctx.fillText(timeText, baseX + tagSize * 1.3, baseY + scriptSize * 0.42);
    ctx.restore();
  }
}

function drawBokehShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  shape: string,
  color: string
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  if (shape === 'heart') {
    const s = r * 0.065;
    ctx.moveTo(0, -4 * s);
    ctx.bezierCurveTo(6 * s, -12 * s, 16 * s, -2 * s, 0, 12 * s);
    ctx.bezierCurveTo(-16 * s, -2 * s, -6 * s, -12 * s, 0, -4 * s);
  } else if (shape === 'star' || shape === 'starburst') {
    const spikes = shape === 'starburst' ? 8 : 5;
    const inner = shape === 'starburst' ? r * 0.24 : r * 0.46;
    for (let i = 0; i < spikes * 2; i++) {
      const rad = i % 2 === 0 ? r : inner;
      const a = (i * Math.PI) / spikes - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
  } else if (shape === 'hexagon') {
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
  } else if (shape === 'diamond') {
    ctx.moveTo(0, -r * 1.15);
    ctx.lineTo(r * 0.85, 0);
    ctx.lineTo(0, r * 1.15);
    ctx.lineTo(-r * 0.85, 0);
    ctx.closePath();
  } else {
    ctx.arc(0, 0, r, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();
}

export function applyPostOverlaysAndCinemaFx(
  ctx: CanvasRenderingContext2D,
  outCanvas: HTMLCanvasElement,
  w: number,
  h: number,
  now: number,
  fx: {
    glow: { on: boolean; strength: number; softness: number };
    halation: { on: boolean; intensity: number; spread: number };
    leaks: { on: boolean; style: string; motion: 'animated' | 'static'; intensity: number };
  },
  P: ProState
) {
  if (fx.glow.on && fx.glow.strength > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = (fx.glow.strength / 100) * 0.45;
    ctx.filter = `blur(${Math.round(4 + (fx.glow.softness / 100) * 18)}px)`;
    ctx.drawImage(outCanvas, 0, 0, w, h);
    ctx.restore();
  }

  if (fx.halation.on && fx.halation.intensity > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.4, w * 0.05, w * 0.5, h * 0.5, w * 0.65);
    const alpha = (fx.halation.intensity / 100) * 0.35;
    grad.addColorStop(0, `rgba(255, 72, 48, ${alpha})`);
    grad.addColorStop(1, 'rgba(255, 32, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // Retro-Shift Super 8 Celluloid dynamic edge leak swell
  if (P.retroShift === 'super8_celluloid' && P.retroShiftIntensity > 10) {
    const swell = Math.max(0, Math.sin(now * 0.0011)) * (P.retroShiftIntensity / 100) * 0.34;
    if (swell > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const g = ctx.createLinearGradient(0, 0, w * 0.36, 0);
      g.addColorStop(0, `rgba(255, 92, 24, ${swell})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  if (fx.leaks.on && fx.leaks.intensity > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const alpha = (fx.leaks.intensity / 100) * 0.72;
    const drift = fx.leaks.motion === 'animated' ? Math.sin(now * 0.0014) * w * 0.08 : 0;
    let g: CanvasGradient;
    if (fx.leaks.style === 'prism_streak') {
      g = ctx.createLinearGradient(drift, 0, w * 0.7 + drift, h);
      g.addColorStop(0, `rgba(255, 90, 60, ${alpha})`);
      g.addColorStop(0.45, `rgba(250, 204, 21, ${alpha * 0.7})`);
      g.addColorStop(0.8, `rgba(56, 189, 248, ${alpha * 0.5})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
    } else if (fx.leaks.style === 'sunset_burn') {
      g = ctx.createRadialGradient(w * 0.88 + drift, h * 0.25, 4, w * 0.88 + drift, h * 0.25, w * 0.65);
      g.addColorStop(0, `rgba(255, 64, 32, ${alpha})`);
      g.addColorStop(0.55, `rgba(249, 115, 22, ${alpha * 0.45})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
    } else if (fx.leaks.style === 'dual_edge') {
      g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, `rgba(255, 110, 40, ${alpha})`);
      g.addColorStop(0.25, 'rgba(0,0,0,0)');
      g.addColorStop(0.75, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(244, 63, 94, ${alpha})`);
    } else {
      g = ctx.createRadialGradient(w * 0.08 + drift, h * 0.14, 4, w * 0.08 + drift, h * 0.14, w * 0.6);
      g.addColorStop(0, `rgba(251, 146, 60, ${alpha})`);
      g.addColorStop(0.55, `rgba(253, 224, 71, ${alpha * 0.4})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  if (P.bokeh.on && P.bokeh.intensity > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const alpha = (P.bokeh.intensity / 100) * 0.48;
    const rBase = P.bokeh.size * (w / 420);
    const spots: [number, number, number, string][] = [
      [0.12, 0.18, 1.0, 'rgba(255, 220, 150,'],
      [0.86, 0.22, 1.15, 'rgba(251, 176, 98,'],
      [0.16, 0.68, 0.9, 'rgba(253, 186, 116,'],
      [0.88, 0.64, 1.05, 'rgba(244, 114, 182,'],
      [0.24, 0.34, 0.78, 'rgba(254, 240, 138,'],
      [0.78, 0.42, 0.82, 'rgba(167, 243, 208,'],
    ];
    for (const [bx, by, scale, colPrefix] of spots) {
      const fDist = Math.hypot(bx - P.focusPoint.x, by - P.focusPoint.y);
      const fade = Math.max(0, Math.min(1, (fDist - 0.14) / 0.22));
      if (fade > 0.04) {
        drawBokehShape(ctx, w * bx, h * by, rBase * scale, P.bokeh.shape, `${colPrefix} ${(alpha * fade).toFixed(3)})`);
      }
    }
    ctx.restore();
  }

  if (P.filmBurn.on && P.filmBurn.opacity > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const op = P.filmBurn.opacity / 100;
    const cMap: Record<string, [string, string]> = {
      orange: ['rgba(255, 130, 30,', 'rgba(255, 65, 15,'],
      red: ['rgba(244, 42, 42,', 'rgba(185, 18, 28,'],
      yellow: ['rgba(253, 224, 71,', 'rgba(245, 158, 11,'],
      white: ['rgba(255, 252, 240,', 'rgba(253, 186, 116,'],
      full: ['rgba(255, 120, 40,', 'rgba(239, 68, 68,'],
    };
    const [c1, c2] = cMap[P.filmBurn.style] || cMap.orange;
    let g: CanvasGradient;
    if (P.filmBurn.pos === 'left') g = ctx.createLinearGradient(0, 0, w * 0.48, 0);
    else if (P.filmBurn.pos === 'right') g = ctx.createLinearGradient(w, 0, w * 0.52, 0);
    else if (P.filmBurn.pos === 'top') g = ctx.createLinearGradient(0, 0, 0, h * 0.48);
    else if (P.filmBurn.pos === 'bottom') g = ctx.createLinearGradient(0, h, 0, h * 0.52);
    else g = ctx.createRadialGradient(w * 0.5, h * 0.5, 4, w * 0.5, h * 0.5, w * 0.55);
    g.addColorStop(0, `${c1}${op})`);
    g.addColorStop(0.5, `${c2}${op * 0.45})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  if (P.blackBars.on) {
    let barH = 0;
    if (P.blackBars.preset === 'custom') {
      barH = Math.round(h * (P.blackBars.thickness / 100));
    } else {
      const target = parseFloat(P.blackBars.preset) || 2.35;
      const curAspect = w / h;
      if (target > curAspect) {
        const innerH = w / target;
        barH = Math.max(0, Math.round((h - innerH) * 0.5));
      }
    }
    if (barH > 0) {
      ctx.fillStyle = '#070605';
      ctx.fillRect(0, 0, w, barH);
      ctx.fillRect(0, h - barH, w, barH);
    }
  }

  if (P.dateStamp.on) {
    const dObj = P.dateStamp.customDate ? new Date(`${P.dateStamp.customDate}T12:00:00`) : new Date();
    const yy = String(dObj.getFullYear()).slice(-2);
    const yyyy = String(dObj.getFullYear());
    const mm = String(dObj.getMonth() + 1).padStart(2, '0');
    const dd = String(dObj.getDate()).padStart(2, '0');
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    let stamp = `'${yy} ${mm} ${dd}`;
    if (P.dateStamp.style === 'dmy') stamp = `${dd}.${mm}.${yyyy}`;
    else if (P.dateStamp.style === 'mdy') stamp = `${months[dObj.getMonth()]} ${dd} '${yy}`;
    else if (P.dateStamp.style === 'time') {
      const nowD = new Date();
      stamp = `${dd}/${mm}/${yy} ${String(nowD.getHours()).padStart(2, '0')}:${String(nowD.getMinutes()).padStart(2, '0')}`;
    }

    ctx.save();
    const fSize = Math.max(11, Math.round(P.dateStamp.size * (w / 460)));
    ctx.font = `bold ${fSize}px "IBM Plex Mono", "Courier New", monospace`;
    ctx.textAlign = 'right';
    ctx.fillStyle = P.dateStamp.color;
    ctx.shadowColor = P.dateStamp.color;
    ctx.shadowBlur = 6;
    ctx.fillText(stamp, w * (P.dateStamp.x / 100), h * (P.dateStamp.y / 100));
    ctx.restore();
  }

  if (P.camcorderHud.on) {
    const H = P.camcorderHud;
    const m = Math.round(Math.min(w, h) * (H.margin / 100));
    const fSize = Math.max(10, Math.round(h * 0.025));
    ctx.save();
    ctx.font = `bold ${fSize}px "IBM Plex Mono", monospace`;
    ctx.fillStyle = '#f8fafc';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 4;

    if (H.rec) {
      ctx.fillStyle = '#d94336';
      ctx.beginPath();
      ctx.arc(m + fSize * 0.5, m + fSize * 0.5, fSize * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(H.style === 'vhsc' ? 'PLAY/STBY' : 'HI8-CAM', m + fSize * 1.2, m + fSize * 0.85);
    }
    if (H.batt) {
      const bw = fSize * 2.1;
      const bh = fSize * 0.95;
      const bx = w - m - bw - 3;
      const by = m;
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = '#e89b3c';
      ctx.fillRect(bx + 2, by + 2, (bw - 4) * 0.82, bh - 4);
    }
    if (H.tape) {
      ctx.fillStyle = '#f8fafc';
      const modeLbl = H.style === 'minidv' ? 'DV 16BIT  F2.8' : H.style === 'vhsc' ? 'VHS-C  SP' : 'Hi8  SP  AUTO';
      ctx.fillText(modeLbl, m, h - m);
    }
    if (H.time) {
      const sec = Math.floor(now / 1000);
      const hh = String(Math.floor(sec / 3600) % 24).padStart(2, '0');
      const mm = String(Math.floor(sec / 60) % 60).padStart(2, '0');
      const ss = String(sec % 60).padStart(2, '0');
      const ff = String(Math.floor((now % 1000) / 33)).padStart(2, '0');
      ctx.textAlign = 'right';
      ctx.fillText(`${hh}:${mm}:${ss}:${ff}`, w - m, h - m);
    }
    ctx.restore();
  }

  if (P.customText.on && P.customText.text.trim()) {
    const T = P.customText;
    const nowD = new Date();
    const timeStr = nowD.toTimeString().slice(0, 8);
    const dateStr = nowD.toISOString().slice(0, 10);
    const renderedStr = T.text.replace(/\{TIME\}/gi, timeStr).replace(/\{DATE\}/gi, dateStr);
    const fSize = Math.max(11, Math.round(T.size * (w / 460)));

    ctx.save();
    ctx.globalAlpha = T.opacity / 100;
    ctx.translate(w * (T.x / 100), h * (T.y / 100));
    ctx.rotate((T.rotation * Math.PI) / 180);
    ctx.font = `bold ${fSize}px ${T.font}`;
    ctx.textAlign = T.align;
    ctx.textBaseline = 'middle';

    if (T.box) {
      const metrics = ctx.measureText(renderedStr);
      const padX = fSize * 0.55;
      const padY = fSize * 0.35;
      const boxW = metrics.width + padX * 2;
      const boxH = fSize + padY * 2;
      const boxX = T.align === 'center' ? -boxW * 0.5 : T.align === 'right' ? -boxW + padX : -padX;
      ctx.fillStyle = T.boxColor;
      ctx.fillRect(boxX, -boxH * 0.5, boxW, boxH);
    }
    ctx.fillStyle = T.color;
    ctx.fillText(renderedStr, 0, 0);
    ctx.restore();
  }
}

/**
 * Classic Analog Viewfinder Overlay + False Color + Composition Grids + Interactive Focus Reticle
 * Never burned into clean saved PNGs unless burnGuides is explicitly enabled.
 */
export function renderAnalogViewfinderAndGuides(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  now: number,
  P: ProState,
  exposureEv: number,
  avgSceneLum: number,
  isRecordingVideo: boolean,
  isExport: boolean
) {
  if (!isExport && P.falseColor) {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const ire = ((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255) * 100;
      if (ire < 5) {
        d[i] = 124;
        d[i + 1] = 58;
        d[i + 2] = 237;
      } else if (ire < 15) {
        d[i] = 37;
        d[i + 1] = 99;
        d[i + 2] = 235;
      } else if (ire < 32) {
        d[i] = 6;
        d[i + 1] = 182;
        d[i + 2] = 212;
      } else if (ire >= 44 && ire <= 56) {
        d[i] = 34;
        d[i + 1] = 197;
        d[i + 2] = 94;
      } else if (ire >= 62 && ire <= 72) {
        d[i] = 244;
        d[i + 1] = 114;
        d[i + 2] = 182;
      } else if (ire >= 84 && ire < 94) {
        d[i] = 234;
        d[i + 1] = 179;
        d[i + 2] = 8;
      } else if (ire >= 94) {
        d[i] = 239;
        d[i + 1] = 68;
        d[i + 2] = 68;
      } else {
        const g = (ire / 100) * 210;
        d[i] = g;
        d[i + 1] = g;
        d[i + 2] = g;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // Composition grids
  if (!isExport || P.burnGuides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(242, 236, 225, 0.28)';
    ctx.lineWidth = Math.max(1, w / 520);

    if (P.gridThirds) {
      ctx.beginPath();
      ctx.moveTo(w / 3, 0);
      ctx.lineTo(w / 3, h);
      ctx.moveTo((w * 2) / 3, 0);
      ctx.lineTo((w * 2) / 3, h);
      ctx.moveTo(0, h / 3);
      ctx.lineTo(w, h / 3);
      ctx.moveTo(0, (h * 2) / 3);
      ctx.lineTo(w, (h * 2) / 3);
      ctx.stroke();
    }

    if (P.grid4x4) {
      ctx.beginPath();
      for (let i = 1; i <= 3; i++) {
        ctx.moveTo((w * i) / 4, 0);
        ctx.lineTo((w * i) / 4, h);
        ctx.moveTo(0, (h * i) / 4);
        ctx.lineTo(w, (h * i) / 4);
      }
      ctx.stroke();
    }

    if (P.gridGolden) {
      const phi = 0.61803398875;
      const invPhi = 1 - phi;
      ctx.strokeStyle = 'rgba(232, 155, 60, 0.45)';
      ctx.beginPath();
      ctx.moveTo(w * invPhi, 0);
      ctx.lineTo(w * invPhi, h);
      ctx.moveTo(w * phi, 0);
      ctx.lineTo(w * phi, h);
      ctx.moveTo(0, h * invPhi);
      ctx.lineTo(w, h * invPhi);
      ctx.moveTo(0, h * phi);
      ctx.lineTo(w, h * phi);
      ctx.stroke();

      if (P.goldenOrient !== 'grid_only') {
        ctx.save();
        if (P.goldenOrient === 'tr') {
          ctx.translate(w, 0);
          ctx.scale(-1, 1);
        } else if (P.goldenOrient === 'bl') {
          ctx.translate(0, h);
          ctx.scale(1, -1);
        } else if (P.goldenOrient === 'br') {
          ctx.translate(w, h);
          ctx.scale(-1, -1);
        }

        let rx = 0;
        let ry = 0;
        let rw = w;
        let rh = h;
        ctx.strokeStyle = 'rgba(232, 155, 60, 0.65)';
        ctx.lineWidth = Math.max(1.1, w / 400);
        ctx.beginPath();
        for (let step = 0; step < 8; step++) {
          const dir = step % 4;
          if (dir === 0) {
            const sq = rh;
            ctx.arc(rx + sq, ry + sq, sq, Math.PI, Math.PI * 1.5);
            rx += sq;
            rw -= sq;
          } else if (dir === 1) {
            const sq = rw;
            ctx.arc(rx, ry + sq, sq, Math.PI * 1.5, 0);
            ry += sq;
            rh -= sq;
          } else if (dir === 2) {
            const sq = rh;
            ctx.arc(rx + rw - sq, ry, sq, 0, Math.PI * 0.5);
            rw -= sq;
          } else {
            const sq = rw;
            ctx.arc(rx + sq, ry + rh - sq, sq, Math.PI * 0.5, Math.PI);
            rh -= sq;
          }
        }
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // Live Viewfinder & Focus Reticle Overlays (never burned into saved photos)
  if (isExport) return;

  const vf = P.viewfinderStyle;
  const fx = P.focusPoint.x * w;
  const fy = P.focusPoint.y * h;
  const meterNorm = Math.max(-2, Math.min(2, (avgSceneLum / 128 - 1) * 1.4 + exposureEv * 0.65));

  ctx.save();

  if (vf === 'slr_split') {
    // Classic 35mm SLR ground glass split-image prism & microprism collar
    const rOuter = Math.min(w, h) * 0.085;
    const rInner = rOuter * 0.52;

    // Ground glass edge vignette frame
    ctx.strokeStyle = 'rgba(242, 236, 225, 0.38)';
    ctx.lineWidth = Math.max(1, w / 520);
    const pad = Math.round(Math.min(w, h) * 0.045);
    const bLen = Math.round(Math.min(w, h) * 0.045);
    ctx.beginPath();
    ctx.moveTo(pad, pad + bLen);
    ctx.lineTo(pad, pad);
    ctx.lineTo(pad + bLen, pad);
    ctx.moveTo(w - pad - bLen, pad);
    ctx.lineTo(w - pad, pad);
    ctx.lineTo(w - pad, pad + bLen);
    ctx.moveTo(pad, h - pad - bLen);
    ctx.lineTo(pad, h - pad);
    ctx.lineTo(pad + bLen, h - pad);
    ctx.moveTo(w - pad - bLen, h - pad);
    ctx.lineTo(w - pad, h - pad);
    ctx.lineTo(w - pad, h - pad - bLen);
    ctx.stroke();

    // Central Split-Prism Circle at focus point
    ctx.strokeStyle = 'rgba(242, 236, 225, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(fx, fy, rOuter, 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = 'rgba(232, 155, 60, 0.75)';
    ctx.beginPath();
    ctx.arc(fx, fy, rInner, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Split prism horizontal line
    ctx.strokeStyle = 'rgba(242, 236, 225, 0.65)';
    ctx.beginPath();
    ctx.moveTo(fx - rInner, fy);
    ctx.lineTo(fx + rInner, fy);
    ctx.stroke();

    // Bottom SLR LED Light Meter Bar
    const barW = Math.min(w * 0.52, 220);
    const barH = 22;
    const bx = (w - barW) * 0.5;
    const by = h - pad - barH;
    ctx.fillStyle = 'rgba(15, 14, 12, 0.72)';
    ctx.fillRect(bx, by, barW, barH);
    ctx.strokeStyle = 'rgba(242, 236, 225, 0.22)';
    ctx.strokeRect(bx, by, barW, barH);

    ctx.font = `600 ${Math.max(9, Math.round(h * 0.018))}px "IBM Plex Mono", monospace`;
    ctx.textBaseline = 'middle';
    const marks = ['-2', '-1', '0', '+1', '+2'];
    marks.forEach((m, idx) => {
      const mx = bx + 20 + (idx / 4) * (barW - 40);
      ctx.fillStyle = m === '0' ? '#e89b3c' : 'rgba(242, 236, 225, 0.65)';
      ctx.textAlign = 'center';
      ctx.fillText(m, mx, by + barH * 0.52);
    });

    // Live Exposure Needle
    const needleX = bx + 20 + ((meterNorm + 2) / 4) * (barW - 40);
    ctx.fillStyle = Math.abs(meterNorm) < 0.35 ? '#4ade80' : '#d94336';
    ctx.beginPath();
    ctx.arc(needleX, by + 4, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (vf === 'rangefinder') {
    // Leica M-style brightline framelines + center rangefinder patch
    const insetX = w * 0.085;
    const insetY = h * 0.085;
    ctx.strokeStyle = 'rgba(242, 236, 225, 0.68)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(insetX, insetY, w - insetX * 2, h - insetY * 2);

    // Inner 50mm brightline corners
    const in50X = w * 0.16;
    const in50Y = h * 0.16;
    const cLen = 18;
    ctx.strokeStyle = 'rgba(232, 155, 60, 0.75)';
    ctx.beginPath();
    ctx.moveTo(in50X, in50Y + cLen);
    ctx.lineTo(in50X, in50Y);
    ctx.lineTo(in50X + cLen, in50Y);
    ctx.moveTo(w - in50X - cLen, in50Y);
    ctx.lineTo(w - in50X, in50Y);
    ctx.lineTo(w - in50X, in50Y + cLen);
    ctx.moveTo(in50X, h - in50Y - cLen);
    ctx.lineTo(in50X, h - in50Y);
    ctx.lineTo(in50X + cLen, h - in50Y);
    ctx.moveTo(w - in50X - cLen, h - in50Y);
    ctx.lineTo(w - in50X, h - in50Y);
    ctx.lineTo(w - in50X, h - in50Y - cLen);
    ctx.stroke();

    // Rangefinder Yellow Focus Patch
    const pw = Math.min(w, h) * 0.09;
    const ph = pw * 0.72;
    ctx.fillStyle = 'rgba(232, 155, 60, 0.16)';
    ctx.fillRect(fx - pw * 0.5, fy - ph * 0.5, pw, ph);
    ctx.strokeStyle = 'rgba(232, 155, 60, 0.85)';
    ctx.strokeRect(fx - pw * 0.5, fy - ph * 0.5, pw, ph);

    ctx.fillStyle = '#e89b3c';
    ctx.font = `600 ${Math.max(10, Math.round(h * 0.02))}px "IBM Plex Mono", monospace`;
    ctx.fillText(`35mm/50mm   EV ${exposureEv >= 0 ? '+' : ''}${exposureEv.toFixed(1)}`, insetX + 8, h - insetY - 10);
  } else if (vf === 'super8') {
    // Super 8mm Bolex Gate & Sprocket Marks
    const gatePadX = w * 0.065;
    const gatePadY = h * 0.045;
    ctx.strokeStyle = 'rgba(242, 236, 225, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(gatePadX, gatePadY, w - gatePadX * 2, h - gatePadY * 2, 16);
    ctx.stroke();

    // Animated left film sprocket perforations
    const spCount = 7;
    const offset = isRecordingVideo ? (now * 0.06) % (h / spCount) : 0;
    ctx.fillStyle = 'rgba(242, 236, 225, 0.35)';
    for (let i = -1; i <= spCount; i++) {
      const sy = i * (h / spCount) + offset;
      ctx.fillRect(w * 0.018, sy, w * 0.028, h * 0.042);
    }

    // Center optical crosshair
    ctx.strokeStyle = 'rgba(232, 155, 60, 0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(fx - 12, fy);
    ctx.lineTo(fx + 12, fy);
    ctx.moveTo(fx, fy - 12);
    ctx.lineTo(fx, fy + 12);
    ctx.stroke();

    ctx.fillStyle = isRecordingVideo ? '#d94336' : 'rgba(242, 236, 225, 0.82)';
    ctx.font = `700 ${Math.max(10, Math.round(h * 0.02))}px "IBM Plex Mono", monospace`;
    ctx.fillText(isRecordingVideo ? 'RUN 18 FPS' : 'STBY 18 FPS', gatePadX + 10, gatePadY + 18);
  } else if (vf === 'medium_6x6') {
    // Waist-level Medium Format 6x6 Ground Glass + Horizon Level
    const pad = Math.round(Math.min(w, h) * 0.055);
    ctx.strokeStyle = 'rgba(242, 236, 225, 0.42)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

    // Center focus reticle
    ctx.strokeStyle = 'rgba(232, 155, 60, 0.85)';
    ctx.beginPath();
    ctx.arc(fx, fy, Math.min(w, h) * 0.05, 0, Math.PI * 2);
    ctx.stroke();

    // Horizon level bar
    const lvlW = 72;
    const lx = (w - lvlW) * 0.5;
    const ly = pad + 14;
    ctx.strokeStyle = 'rgba(242, 236, 225, 0.5)';
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + lvlW, ly);
    ctx.stroke();
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.arc(w * 0.5, ly, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Classic iPhone-style yellow square AF/MF focus reticle with inward mid-edge ticks
  const customFocusMoved =
    Math.hypot(P.focusPoint.x - 0.5, P.focusPoint.y - 0.5) > 0.015;
  if (customFocusMoved || P.focusMode !== 'sharp' || vf === 'clean') {
    const boxSize = Math.round(Math.min(w, h) * 0.16);
    const half = boxSize * 0.5;
    const tick = Math.max(4, Math.round(boxSize * 0.12));
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.92)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(fx - half, fy - half, boxSize, boxSize);

    ctx.beginPath();
    // Top, bottom, left, right inward center ticks
    ctx.moveTo(fx, fy - half);
    ctx.lineTo(fx, fy - half + tick);
    ctx.moveTo(fx, fy + half);
    ctx.lineTo(fx, fy + half - tick);
    ctx.moveTo(fx - half, fy);
    ctx.lineTo(fx - half + tick, fy);
    ctx.moveTo(fx + half, fy);
    ctx.lineTo(fx + half - tick, fy);
    ctx.stroke();

    if (P.focusMode !== 'sharp') {
      ctx.font = `600 9px "IBM Plex Mono", monospace`;
      ctx.fillStyle = '#facc15';
      ctx.textAlign = 'left';
      ctx.fillText(P.focusMode.toUpperCase(), fx - half, fy + half + 11);
    }
  }

  ctx.restore();
}

export interface CustomFilterRenderOptions {
  date?: Date;
  timeText?: string;
  dateText?: string;
  caption?: string;
  tagText?: string;
  dayText?: string;
  topText?: string;
  bottomText?: string;
  topEmojis?: string;
  centerLabel?: string;
  captionText?: string;
  labelText?: string;
  amount?: number;
  strength?: number;
  steps?: number;
  blurStrength?: number;
  lift?: number;
}

function runSingleFilter(
  modeKey: string,
  ctx: CanvasRenderingContext2D,
  srcCanvas: HTMLCanvasElement
) {
  const fxCanvas = document.createElement('canvas');
  fxCanvas.width = srcCanvas.width;
  fxCanvas.height = srcCanvas.height;
  const effCanvas = document.createElement('canvas');
  effCanvas.width = srcCanvas.width;
  effCanvas.height = srcCanvas.height;
  renderVisualModes(
    ctx,
    srcCanvas,
    fxCanvas,
    effCanvas,
    ctx.canvas.width || srcCanvas.width,
    ctx.canvas.height || srcCanvas.height,
    modeKey,
    performance.now(),
    { x: 0.5, y: 0.5 }
  );
}

export const applyDreamyPastelHaze = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('dreamy_pastel_haze', ctx, srcCanvas);
export const applyNeonShiftStamp = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('neon_shift_stamp', ctx, srcCanvas);
export const applyGoldenWarmth = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('golden_warmth', ctx, srcCanvas);
export const applyRoundedLifeAtCard = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('rounded_life_at_card', ctx, srcCanvas);
export const applyVerticalNameAndScript = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('vertical_name_script', ctx, srcCanvas);
export const applyGrungeFrameStamp = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('grunge_frame_stamp', ctx, srcCanvas);
export const applyRadialZoomBlur = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('radial_zoom_blur', ctx, srcCanvas);
export const applyRoundedPortraitTime = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('rounded_portrait_time', ctx, srcCanvas);
export const applyRadialVignetteBlur = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('radial_vignette_blur', ctx, srcCanvas);
export const applyTornMonoStrip = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('torn_mono_strip', ctx, srcCanvas);
export const applyLockscreenOverlay = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('lockscreen_overlay', ctx, srcCanvas);
export const applyWarmMatteFilm = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('warm_matte_film', ctx, srcCanvas);
export const applySoftGrainTimeFeel = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('soft_grain_time_feel', ctx, srcCanvas);
export const applyShutterDrag = (ctx: CanvasRenderingContext2D, srcCanvas: HTMLCanvasElement) =>
  runSingleFilter('shutter_drag', ctx, srcCanvas);

export const FILTERS = {
  dreamy_pastel_haze: applyDreamyPastelHaze,
  neon_shift_stamp: applyNeonShiftStamp,
  golden_warmth: applyGoldenWarmth,
  rounded_life_at_card: applyRoundedLifeAtCard,
  vertical_name_script: applyVerticalNameAndScript,
  grunge_frame_stamp: applyGrungeFrameStamp,
  radial_zoom_blur: applyRadialZoomBlur,
  rounded_portrait_time: applyRoundedPortraitTime,
  radial_vignette_blur: applyRadialVignetteBlur,
  torn_mono_strip: applyTornMonoStrip,
  lockscreen_overlay: applyLockscreenOverlay,
  warm_matte_film: applyWarmMatteFilm,
  soft_grain_time_feel: applySoftGrainTimeFeel,
  shutter_drag: applyShutterDrag,
} as const;

export function renderFilter(
  filterKey: keyof typeof FILTERS | string,
  outCanvas: HTMLCanvasElement,
  srcCanvas: HTMLCanvasElement
) {
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return;
  const fn = FILTERS[filterKey as keyof typeof FILTERS];
  if (!fn) {
    ctx.drawImage(srcCanvas, 0, 0, outCanvas.width, outCanvas.height);
    return;
  }
  fn(ctx, srcCanvas);
}

