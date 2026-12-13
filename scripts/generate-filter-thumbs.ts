import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { renderAsciiAndBrailleModes, renderVisualModes } from '../src/engine/filtersAndViewfinder';
import { FILTER_CATALOG } from '../src/types/camera';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SAMPLE_IMAGE = path.join(__dirname, 'filter-sample.jpg');
const OUT_DIR = path.join(ROOT, 'public', 'filter-thumbs');

const SIZE = 116; // Triggers thumbnail-tuned scaling (< 120px) in filtersAndViewfinder.ts while staying sharp on mobile Retina displays
const ASCII_MODES = new Set(['mono', 'phosphor', 'amber', 'invert', 'braille']);

function parseCssColor(color: string): [number, number, number, number] {
  const c = color.trim().toLowerCase();
  if (c === 'transparent') return [0, 0, 0, 0];
  if (c.startsWith('#')) {
    const hex = c.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
        1,
      ];
    }
    if (hex.length === 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
        1,
      ];
    }
  }
  const rgba = c.match(/^rgba?\(([^)]+)\)$/);
  if (rgba) {
    const parts = rgba[1].split(',').map((s) => parseFloat(s.trim()));
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0, parts.length >= 4 ? parts[3] : 1];
  }
  return [255, 255, 255, 1];
}

function toImColor(color: string, extraAlpha = 1): string {
  const [r, g, b, a] = parseCssColor(color);
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${Math.max(0, Math.min(1, a * extraAlpha)).toFixed(3)})`;
}

function escapeDrawText(str: string): string {
  return str.replace(/%/g, '%%').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function mapFontName(cssFont: string, hasBraille: boolean): string {
  if (hasBraille) return 'DejaVu-Sans';
  const lower = cssFont.toLowerCase();
  const bold =
    lower.includes('900') || lower.includes('800') || lower.includes('bold') || lower.includes('700');
  if (lower.includes('mono') || lower.includes('courier')) {
    return bold ? 'DejaVu-Sans-Mono-Bold' : 'DejaVu-Sans-Mono';
  }
  if (lower.includes('serif') || lower.includes('georgia') || lower.includes('times')) {
    return bold ? 'DejaVu-Serif-Bold' : 'DejaVu-Serif';
  }
  return bold ? 'DejaVu-Sans-Bold' : 'DejaVu-Sans';
}

function parseFontSize(fontStr: string): number {
  const m = fontStr.match(/(\d+(?:\.\d+)?)px/);
  return m ? parseFloat(m[1]) : 12;
}

interface ColorStop {
  offset: number;
  rgba: [number, number, number, number];
}

class ShimGradient {
  stops: ColorStop[] = [];
  constructor(
    public kind: 'linear' | 'radial',
    public coords: number[]
  ) {}
  addColorStop(offset: number, color: string) {
    this.stops.push({ offset, rgba: parseCssColor(color) });
    this.stops.sort((a, b) => a.offset - b.offset);
  }
  sample(tRaw: number): [number, number, number, number] {
    if (this.stops.length === 0) return [0, 0, 0, 0];
    const t = Math.max(0, Math.min(1, tRaw));
    if (t <= this.stops[0].offset) return this.stops[0].rgba;
    const last = this.stops[this.stops.length - 1];
    if (t >= last.offset) return last.rgba;
    for (let i = 0; i < this.stops.length - 1; i++) {
      const a = this.stops[i];
      const b = this.stops[i + 1];
      if (t >= a.offset && t <= b.offset) {
        const span = Math.max(1e-6, b.offset - a.offset);
        const f = (t - a.offset) / span;
        return [
          a.rgba[0] + (b.rgba[0] - a.rgba[0]) * f,
          a.rgba[1] + (b.rgba[1] - a.rgba[1]) * f,
          a.rgba[2] + (b.rgba[2] - a.rgba[2]) * f,
          a.rgba[3] + (b.rgba[3] - a.rgba[3]) * f,
        ];
      }
    }
    return last.rgba;
  }
}

interface CtxState {
  fillStyle: string | ShimGradient;
  strokeStyle: string | ShimGradient;
  lineWidth: number;
  globalAlpha: number;
  imageSmoothingEnabled: boolean;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
}

class ShimCanvas {
  private _width: number;
  private _height: number;
  data: Uint8ClampedArray;
  private ctx: ShimContext2D | null = null;

  constructor(width = SIZE, height = SIZE) {
    this._width = width;
    this._height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  get width() {
    return this._width;
  }
  set width(v: number) {
    const nv = Math.max(1, Math.round(v));
    if (nv !== this._width) {
      this._width = nv;
      this.data = new Uint8ClampedArray(this._width * this._height * 4);
      if (this.ctx) this.ctx.resetTransient();
    }
  }

  get height() {
    return this._height;
  }
  set height(v: number) {
    const nv = Math.max(1, Math.round(v));
    if (nv !== this._height) {
      this._height = nv;
      this.data = new Uint8ClampedArray(this._width * this._height * 4);
      if (this.ctx) this.ctx.resetTransient();
    }
  }

  getContext(): ShimContext2D {
    if (!this.ctx) {
      this.ctx = new ShimContext2D(this);
    }
    return this.ctx;
  }
}

class ShimContext2D {
  private imArgs: string[] = [];
  private pathOps: Array<
    | { kind: 'line'; x0: number; y0: number; x1: number; y1: number }
    | { kind: 'arc'; cx: number; cy: number; r: number; a0: number; a1: number }
  > = [];
  private curX = 0;
  private curY = 0;
  private stack: CtxState[] = [];
  private state: CtxState = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
  };

  constructor(private canvas: ShimCanvas) {}

  resetTransient() {
    this.imArgs = [];
    this.pathOps = [];
  }

  get width() {
    return this.canvas.width;
  }
  get height() {
    return this.canvas.height;
  }

  get fillStyle() {
    return this.state.fillStyle;
  }
  set fillStyle(v: string | ShimGradient) {
    this.state.fillStyle = v;
  }

  get strokeStyle() {
    return this.state.strokeStyle;
  }
  set strokeStyle(v: string | ShimGradient) {
    this.state.strokeStyle = v;
  }

  get lineWidth() {
    return this.state.lineWidth;
  }
  set lineWidth(v: number) {
    this.state.lineWidth = v;
  }

  get globalAlpha() {
    return this.state.globalAlpha;
  }
  set globalAlpha(v: number) {
    this.state.globalAlpha = v;
  }

  get imageSmoothingEnabled() {
    return this.state.imageSmoothingEnabled;
  }
  set imageSmoothingEnabled(v: boolean) {
    this.state.imageSmoothingEnabled = v;
  }

  get font() {
    return this.state.font;
  }
  set font(v: string) {
    this.state.font = v;
  }

  get textAlign() {
    return this.state.textAlign;
  }
  set textAlign(v: CanvasTextAlign) {
    this.state.textAlign = v;
  }

  get textBaseline() {
    return this.state.textBaseline;
  }
  set textBaseline(v: CanvasTextBaseline) {
    this.state.textBaseline = v;
  }

  get shadowColor() {
    return this.state.shadowColor;
  }
  set shadowColor(v: string) {
    this.state.shadowColor = v;
  }

  get shadowBlur() {
    return this.state.shadowBlur;
  }
  set shadowBlur(v: number) {
    this.state.shadowBlur = v;
  }

  get shadowOffsetX() {
    return this.state.shadowOffsetX;
  }
  set shadowOffsetX(v: number) {
    this.state.shadowOffsetX = v;
  }

  get shadowOffsetY() {
    return this.state.shadowOffsetY;
  }
  set shadowOffsetY(v: number) {
    this.state.shadowOffsetY = v;
  }

  save() {
    this.stack.push({ ...this.state });
  }

  restore() {
    const prev = this.stack.pop();
    if (prev) this.state = prev;
  }

  translate() {
    // Only used in App.tsx / non-thumbnail passes
  }

  scale() {
    // Only used when mirroring live camera
  }

  clearRect(x: number, y: number, w: number, h: number) {
    this.flushIm();
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.canvas.width, Math.ceil(x + w));
    const y1 = Math.min(this.canvas.height, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const i = (yy * this.canvas.width + xx) * 4;
        this.canvas.data[i] = 0;
        this.canvas.data[i + 1] = 0;
        this.canvas.data[i + 2] = 0;
        this.canvas.data[i + 3] = 255;
      }
    }
  }

  createImageData(w: number, h: number) {
    return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  }

  getImageData(x: number, y: number, w: number, h: number) {
    this.flushIm();
    const out = new Uint8ClampedArray(w * h * 4);
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    for (let yy = 0; yy < h; yy++) {
      const sy = Math.max(0, Math.min(ch - 1, y + yy));
      for (let xx = 0; xx < w; xx++) {
        const sx = Math.max(0, Math.min(cw - 1, x + xx));
        const si = (sy * cw + sx) * 4;
        const di = (yy * w + xx) * 4;
        out[di] = this.canvas.data[si];
        out[di + 1] = this.canvas.data[si + 1];
        out[di + 2] = this.canvas.data[si + 2];
        out[di + 3] = this.canvas.data[si + 3];
      }
    }
    return { width: w, height: h, data: out };
  }

  putImageData(img: { data: Uint8ClampedArray; width: number; height: number }, dx: number, dy: number) {
    this.imArgs.length = 0;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    for (let yy = 0; yy < img.height; yy++) {
      const ty = dy + yy;
      if (ty < 0 || ty >= ch) continue;
      for (let xx = 0; xx < img.width; xx++) {
        const tx = dx + xx;
        if (tx < 0 || tx >= cw) continue;
        const si = (yy * img.width + xx) * 4;
        const di = (ty * cw + tx) * 4;
        this.canvas.data[di] = img.data[si];
        this.canvas.data[di + 1] = img.data[si + 1];
        this.canvas.data[di + 2] = img.data[si + 2];
        this.canvas.data[di + 3] = img.data[si + 3];
      }
    }
  }

  drawImage(
    srcCanvas: ShimCanvas,
    dx: number,
    dy: number,
    dw = srcCanvas.width,
    dh = srcCanvas.height
  ) {
    srcCanvas.getContext().flushIm();
    this.flushIm();

    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const sw = srcCanvas.width;
    const sh = srcCanvas.height;
    const alpha = Math.max(0, Math.min(1, this.state.globalAlpha));
    const nearest = !this.state.imageSmoothingEnabled;

    const x0 = Math.max(0, Math.floor(dx));
    const y0 = Math.max(0, Math.floor(dy));
    const x1 = Math.min(cw, Math.ceil(dx + dw));
    const y1 = Math.min(ch, Math.ceil(dy + dh));

    for (let y = y0; y < y1; y++) {
      const v = ((y + 0.5 - dy) / dh) * sh - 0.5;
      for (let x = x0; x < x1; x++) {
        const u = ((x + 0.5 - dx) / dw) * sw - 0.5;
        let sr = 0;
        let sg = 0;
        let sb = 0;

        if (nearest) {
          const sx = Math.max(0, Math.min(sw - 1, Math.round(u)));
          const sy = Math.max(0, Math.min(sh - 1, Math.round(v)));
          const si = (sy * sw + sx) * 4;
          sr = srcCanvas.data[si];
          sg = srcCanvas.data[si + 1];
          sb = srcCanvas.data[si + 2];
        } else {
          const ix = Math.max(0, Math.min(sw - 1, Math.floor(u)));
          const iy = Math.max(0, Math.min(sh - 1, Math.floor(v)));
          const ix1 = Math.min(sw - 1, ix + 1);
          const iy1 = Math.min(sh - 1, iy + 1);
          const fx = Math.max(0, Math.min(1, u - ix));
          const fy = Math.max(0, Math.min(1, v - iy));
          const i00 = (iy * sw + ix) * 4;
          const i10 = (iy * sw + ix1) * 4;
          const i01 = (iy1 * sw + ix) * 4;
          const i11 = (iy1 * sw + ix1) * 4;
          const w00 = (1 - fx) * (1 - fy);
          const w10 = fx * (1 - fy);
          const w01 = (1 - fx) * fy;
          const w11 = fx * fy;
          sr =
            srcCanvas.data[i00] * w00 +
            srcCanvas.data[i10] * w10 +
            srcCanvas.data[i01] * w01 +
            srcCanvas.data[i11] * w11;
          sg =
            srcCanvas.data[i00 + 1] * w00 +
            srcCanvas.data[i10 + 1] * w10 +
            srcCanvas.data[i01 + 1] * w01 +
            srcCanvas.data[i11 + 1] * w11;
          sb =
            srcCanvas.data[i00 + 2] * w00 +
            srcCanvas.data[i10 + 2] * w10 +
            srcCanvas.data[i01 + 2] * w01 +
            srcCanvas.data[i11 + 2] * w11;
        }

        const di = (y * cw + x) * 4;
        this.canvas.data[di] = Math.round(this.canvas.data[di] * (1 - alpha) + sr * alpha);
        this.canvas.data[di + 1] = Math.round(this.canvas.data[di + 1] * (1 - alpha) + sg * alpha);
        this.canvas.data[di + 2] = Math.round(this.canvas.data[di + 2] * (1 - alpha) + sb * alpha);
        this.canvas.data[di + 3] = 255;
      }
    }
  }

  createLinearGradient(x0: number, y0: number, x1: number, y1: number) {
    return new ShimGradient('linear', [x0, y0, x1, y1]);
  }

  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) {
    return new ShimGradient('radial', [x0, y0, r0, x1, y1, r1]);
  }

  fillRect(x: number, y: number, w: number, h: number) {
    this.flushIm();
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(cw, Math.ceil(x + w));
    const y1 = Math.min(ch, Math.ceil(y + h));
    const gAlpha = Math.max(0, Math.min(1, this.state.globalAlpha));
    const paint = this.state.fillStyle;

    if (typeof paint === 'string') {
      const [pr, pg, pb, pa] = parseCssColor(paint);
      const a = pa * gAlpha;
      const inv = 1 - a;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * cw + xx) * 4;
          this.canvas.data[i] = Math.round(this.canvas.data[i] * inv + pr * a);
          this.canvas.data[i + 1] = Math.round(this.canvas.data[i + 1] * inv + pg * a);
          this.canvas.data[i + 2] = Math.round(this.canvas.data[i + 2] * inv + pb * a);
          this.canvas.data[i + 3] = 255;
        }
      }
      return;
    }

    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        let t = 0;
        if (paint.kind === 'linear') {
          const [lx0, ly0, lx1, ly1] = paint.coords;
          const dx = lx1 - lx0;
          const dy = ly1 - ly0;
          const len2 = Math.max(1e-6, dx * dx + dy * dy);
          t = ((xx - lx0) * dx + (yy - ly0) * dy) / len2;
        } else {
          const [, , r0, cx, cy, r1] = paint.coords;
          const d = Math.hypot(xx - cx, yy - cy);
          t = (d - r0) / Math.max(1e-6, r1 - r0);
        }
        const [pr, pg, pb, pa] = paint.sample(t);
        const a = pa * gAlpha;
        const inv = 1 - a;
        const i = (yy * cw + xx) * 4;
        this.canvas.data[i] = Math.round(this.canvas.data[i] * inv + pr * a);
        this.canvas.data[i + 1] = Math.round(this.canvas.data[i + 1] * inv + pg * a);
        this.canvas.data[i + 2] = Math.round(this.canvas.data[i + 2] * inv + pb * a);
        this.canvas.data[i + 3] = 255;
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number) {
    if (typeof this.state.strokeStyle !== 'string') return;
    const lw = Math.max(1, this.state.lineWidth);
    const half = lw / 2;
    const prevFill = this.state.fillStyle;
    this.state.fillStyle = this.state.strokeStyle;
    this.fillRect(x - half, y - half, w + lw, lw);
    this.fillRect(x - half, y + h - half, w + lw, lw);
    this.fillRect(x - half, y - half, lw, h + lw);
    this.fillRect(x + w - half, y - half, lw, h + lw);
    this.state.fillStyle = prevFill;
  }

  beginPath() {
    this.pathOps = [];
  }

  moveTo(x: number, y: number) {
    this.curX = x;
    this.curY = y;
  }

  lineTo(x: number, y: number) {
    this.pathOps.push({ kind: 'line', x0: this.curX, y0: this.curY, x1: x, y1: y });
    this.curX = x;
    this.curY = y;
  }

  arc(cx: number, cy: number, r: number, a0: number, a1: number) {
    this.pathOps.push({ kind: 'arc', cx, cy, r, a0, a1 });
  }

  stroke() {
    if (this.pathOps.length === 0 || typeof this.state.strokeStyle !== 'string') return;
    const strokeCol = toImColor(this.state.strokeStyle, this.state.globalAlpha);
    this.imArgs.push('-fill', 'none', '-stroke', strokeCol, '-strokewidth', String(Math.max(1, this.state.lineWidth)));
    for (const op of this.pathOps) {
      if (op.kind === 'line') {
        this.imArgs.push('-draw', `line ${op.x0.toFixed(1)},${op.y0.toFixed(1)} ${op.x1.toFixed(1)},${op.y1.toFixed(1)}`);
      } else {
        const deg0 = (op.a0 * 180) / Math.PI;
        const deg1 = (op.a1 * 180) / Math.PI;
        this.imArgs.push(
          '-draw',
          `arc ${(op.cx - op.r).toFixed(1)},${(op.cy - op.r).toFixed(1)} ${(op.cx + op.r).toFixed(1)},${(op.cy + op.r).toFixed(1)} ${deg0.toFixed(1)},${deg1.toFixed(1)}`
        );
      }
    }
    this.imArgs.push('-stroke', 'none');
    this.pathOps = [];
  }

  private pushImText(text: string, x: number, y: number, isStroke: boolean) {
    const size = parseFontSize(this.state.font);
    const hasBraille = /[\u2800-\u28ff]/.test(text);
    const fontName = mapFontName(this.state.font, hasBraille);
    let drawX = x;
    let gravity = 'NorthWest';
    if (this.state.textAlign === 'center') {
      gravity = 'North';
      drawX = x - this.canvas.width * 0.5;
    } else if (this.state.textAlign === 'right') {
      gravity = 'NorthEast';
      drawX = this.canvas.width - x;
    }

    let dy = 0;
    if (this.state.textBaseline === 'middle') dy = -size * 0.55;
    else if (this.state.textBaseline === 'bottom') dy = -size * 1.1;
    else if (this.state.textBaseline === 'alphabetic') dy = -size * 0.85;
    const drawY = y + dy;

    this.imArgs.push('-font', fontName, '-pointsize', size.toFixed(1), '-gravity', gravity);

    if (!isStroke && this.state.shadowBlur > 0 && this.state.shadowColor !== 'transparent') {
      const shCol = toImColor(this.state.shadowColor, this.state.globalAlpha * 0.75);
      this.imArgs.push(
        '-fill',
        shCol,
        '-stroke',
        'none',
        '-annotate',
        `${drawX + this.state.shadowOffsetX >= 0 ? '+' : ''}${(drawX + this.state.shadowOffsetX).toFixed(1)}${drawY + this.state.shadowOffsetY >= 0 ? '+' : ''}${(drawY + this.state.shadowOffsetY).toFixed(1)}`,
        escapeDrawText(text)
      );
    }

    if (isStroke && typeof this.state.strokeStyle === 'string') {
      this.imArgs.push(
        '-fill',
        'none',
        '-stroke',
        toImColor(this.state.strokeStyle, this.state.globalAlpha),
        '-strokewidth',
        String(Math.max(1, this.state.lineWidth)),
        '-annotate',
        `${drawX >= 0 ? '+' : ''}${drawX.toFixed(1)}${drawY >= 0 ? '+' : ''}${drawY.toFixed(1)}`,
        escapeDrawText(text)
      );
    } else if (typeof this.state.fillStyle === 'string') {
      this.imArgs.push(
        '-fill',
        toImColor(this.state.fillStyle, this.state.globalAlpha),
        '-stroke',
        'none',
        '-annotate',
        `${drawX >= 0 ? '+' : ''}${drawX.toFixed(1)}${drawY >= 0 ? '+' : ''}${drawY.toFixed(1)}`,
        escapeDrawText(text)
      );
    }
  }

  fillText(text: string, x: number, y: number) {
    this.pushImText(text, x, y, false);
  }

  strokeText(text: string, x: number, y: number) {
    this.pushImText(text, x, y, true);
  }

  flushIm() {
    if (this.imArgs.length === 0) return;
    const args = [
      '-size',
      `${this.canvas.width}x${this.canvas.height}`,
      '-depth',
      '8',
      'rgba:-',
      ...this.imArgs,
      '-depth',
      '8',
      'rgba:-',
    ];
    this.imArgs = [];
    const out = execFileSync('convert', args, {
      input: Buffer.from(this.canvas.data.buffer, this.canvas.data.byteOffset, this.canvas.data.byteLength),
      maxBuffer: 16 * 1024 * 1024,
    });
    this.canvas.data.set(out.subarray(0, this.canvas.data.length));
  }
}

function loadBaseRgba(samplePath: string, size: number): Uint8ClampedArray {
  const raw = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      samplePath,
      '-vf',
      `scale=${size}:${size}:force_original_aspect_ratio=increase,crop=${size}:${size}`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-',
    ],
    { maxBuffer: 16 * 1024 * 1024 }
  );
  return new Uint8ClampedArray(raw);
}

function saveJpeg(rgba: Uint8ClampedArray, size: number, outPath: string) {
  execFileSync(
    'convert',
    ['-size', `${size}x${size}`, '-depth', '8', 'rgba:-', '-quality', '84', '-strip', outPath],
    { input: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength) }
  );
}

function main() {
  if (!fs.existsSync(SAMPLE_IMAGE)) {
    throw new Error(`Missing sample photo at ${SAMPLE_IMAGE}`);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const expectedFiles = new Set(FILTER_CATALOG.map((f) => `${f.id}.jpg`));
  for (const entry of fs.readdirSync(OUT_DIR)) {
    if (!expectedFiles.has(entry)) {
      fs.unlinkSync(path.join(OUT_DIR, entry));
    }
  }

  const basePixels = loadBaseRgba(SAMPLE_IMAGE, SIZE);
  const baseCanvas = new ShimCanvas(SIZE, SIZE);
  const fxCanvas = new ShimCanvas(SIZE, SIZE);
  const effCanvas = new ShimCanvas(SIZE, SIZE);
  const outCanvas = new ShimCanvas(SIZE, SIZE);

  const FIXED_NOW = 1765642000000;

  for (const filter of FILTER_CATALOG) {
    baseCanvas.width = SIZE;
    baseCanvas.height = SIZE;
    fxCanvas.width = SIZE;
    fxCanvas.height = SIZE;
    effCanvas.width = SIZE;
    effCanvas.height = SIZE;
    outCanvas.width = SIZE;
    outCanvas.height = SIZE;
    baseCanvas.data.set(basePixels);
    outCanvas.data.fill(0);
    const outCtx = outCanvas.getContext();

    if (ASCII_MODES.has(filter.id)) {
      renderAsciiAndBrailleModes(
        outCtx as unknown as CanvasRenderingContext2D,
        baseCanvas as unknown as HTMLCanvasElement,
        SIZE,
        SIZE,
        filter.id,
        36,
        1.28,
        0.05
      );
    } else {
      renderVisualModes(
        outCtx as unknown as CanvasRenderingContext2D,
        baseCanvas as unknown as HTMLCanvasElement,
        fxCanvas as unknown as HTMLCanvasElement,
        effCanvas as unknown as HTMLCanvasElement,
        SIZE,
        SIZE,
        filter.id,
        FIXED_NOW,
        { x: 0.5, y: 0.42 }
      );
    }

    outCtx.flushIm();
    saveJpeg(outCanvas.data, SIZE, path.join(OUT_DIR, `${filter.id}.jpg`));
  }

  console.log(`Generated ${FILTER_CATALOG.length} static filter thumbnails in ${OUT_DIR}`);
}

main();
