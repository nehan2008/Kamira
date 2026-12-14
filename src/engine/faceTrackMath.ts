/**
 * Pure TypeScript port of face_track.py tracking, subject-locking, gimbal smoothing,
 * virtual camera crop, and pinch-to-zoom math. Constants and behavior match face_track.py.
 */

export type Box = [number, number, number, number]; // [x1, y1, x2, y2] in full-frame video pixels
export type Point2D = [number, number];

export interface Detection {
  box: Box;
  conf: number;
}

export interface Track {
  id: number;
  box: Box;
  conf: number;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function area(b: readonly number[]): number {
  return Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
}

export function center(b: readonly number[]): Point2D {
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

export function inside(b: readonly number[], x: number, y: number): boolean {
  return b[0] <= x && x <= b[2] && b[1] <= y && y <= b[3];
}

export function iou(a: readonly number[], b: readonly number[]): number {
  const ix1 = Math.max(a[0], b[0]);
  const iy1 = Math.max(a[1], b[1]);
  const ix2 = Math.min(a[2], b[2]);
  const iy2 = Math.min(a[3], b[3]);
  const inter = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
  const union = area(a) + area(b) - inter;
  return union > 0 ? inter / union : 0;
}

function dist2D(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

// --------------------------------------------------------------------------
// 1) FaceTracker: stable ids + smoothed boxes from raw per-frame detections
// --------------------------------------------------------------------------
interface InternalTrack {
  box: Box;
  conf: number;
  miss: number;
}

export class FaceTracker {
  private tracks = new Map<number, InternalTrack>();
  private nextId = 1;
  private pairsScratch: Array<[number, number, number]> = [];
  private usedT = new Set<number>();
  private usedD = new Set<number>();
  private staleIds: number[] = [];
  readonly maxAge: number;
  readonly alpha: number;

  constructor(maxAge = 15, alpha = 0.6) {
    this.maxAge = maxAge; // frames a track survives without a detection (~30fps equivalent)
    this.alpha = alpha; // weight of the new measurement (1 = no smoothing)
  }

  reset(): void {
    this.tracks.clear();
    this.nextId = 1;
  }

  private static score(a: readonly number[], b: readonly number[]): number {
    const v = iou(a, b);
    if (v >= 0.15) return 1.0 + v;
    const gate = 1.2 * Math.max(a[2] - a[0], a[3] - a[1]);
    const ax = (a[0] + a[2]) * 0.5;
    const ay = (a[1] + a[3]) * 0.5;
    const bx = (b[0] + b[2]) * 0.5;
    const by = (b[1] + b[3]) * 0.5;
    const d = Math.hypot(ax - bx, ay - by);
    const ratio = area(b) / Math.max(1.0, area(a));
    if (d >= gate || ratio < 0.4 || ratio > 2.5) return 0.0;
    return 0.5 * (1.0 - d / gate) + 1e-6;
  }

  update(dets: readonly Detection[]): Track[] {
    const pairs = this.pairsScratch;
    pairs.length = 0;
    for (const [tid, tr] of this.tracks.entries()) {
      for (let j = 0; j < dets.length; j++) {
        const s = FaceTracker.score(tr.box, dets[j].box);
        if (s > 0) pairs.push([s, tid, j]);
      }
    }
    if (pairs.length > 1) {
      pairs.sort((p, q) => q[0] - p[0]);
    }

    const usedT = this.usedT;
    const usedD = this.usedD;
    usedT.clear();
    usedD.clear();
    const a = this.alpha;
    const oneMinusA = 1 - a;

    for (let k = 0; k < pairs.length; k++) {
      const tid = pairs[k][1];
      const j = pairs[k][2];
      if (usedT.has(tid) || usedD.has(j)) continue;
      usedT.add(tid);
      usedD.add(j);
      const tr = this.tracks.get(tid)!;
      const b = dets[j].box;
      tr.box[0] = a * b[0] + oneMinusA * tr.box[0];
      tr.box[1] = a * b[1] + oneMinusA * tr.box[1];
      tr.box[2] = a * b[2] + oneMinusA * tr.box[2];
      tr.box[3] = a * b[3] + oneMinusA * tr.box[3];
      tr.conf = dets[j].conf;
      tr.miss = 0;
    }

    for (let j = 0; j < dets.length; j++) {
      if (!usedD.has(j)) {
        const b = dets[j].box;
        this.tracks.set(this.nextId, {
          box: [b[0], b[1], b[2], b[3]],
          conf: dets[j].conf,
          miss: 0,
        });
        usedT.add(this.nextId);
        this.nextId += 1;
      }
    }

    const staleIds = this.staleIds;
    staleIds.length = 0;
    for (const [tid, tr] of this.tracks.entries()) {
      if (!usedT.has(tid)) {
        tr.miss += 1;
        if (tr.miss > this.maxAge) {
          staleIds.push(tid);
        }
      }
    }
    for (let i = 0; i < staleIds.length; i++) {
      this.tracks.delete(staleIds[i]);
    }

    const out: Track[] = [];
    for (const [tid, tr] of this.tracks.entries()) {
      if (tr.miss === 0) {
        out.push({ id: tid, box: tr.box, conf: tr.conf });
      }
    }
    return out;
  }
}

// --------------------------------------------------------------------------
// 2) SubjectLock: remembers ONE face, survives short dropouts and id changes
// --------------------------------------------------------------------------
export class SubjectLock {
  id: number | null = null;
  box: Box | null = null;
  lost = 0;
  readonly maxLost: number;
  others = new Set<number>();

  constructor(maxLost = 150) {
    this.maxLost = maxLost;
  }

  get active(): boolean {
    return this.box !== null;
  }

  clear(): void {
    this.id = null;
    this.box = null;
    this.lost = 0;
    this.others.clear();
  }

  private syncOthers(tracks: readonly Track[], selfId: number): void {
    this.others.clear();
    for (let i = 0; i < tracks.length; i++) {
      if (tracks[i].id !== selfId) {
        this.others.add(tracks[i].id);
      }
    }
  }

  lock(t: Track, tracks: readonly Track[] = []): void {
    this.id = t.id;
    if (!this.box) {
      this.box = [t.box[0], t.box[1], t.box[2], t.box[3]];
    } else {
      this.box[0] = t.box[0];
      this.box[1] = t.box[1];
      this.box[2] = t.box[2];
      this.box[3] = t.box[3];
    }
    this.lost = 0;
    this.syncOthers(tracks, t.id);
  }

  static bodyBox(b: readonly number[]): Box {
    const w = b[2] - b[0];
    const h = b[3] - b[1];
    return [b[0] - 0.75 * w, b[1] - 0.5 * h, b[2] + 0.75 * w, b[3] + 3.5 * h];
  }

  lockAt(tracks: readonly Track[], x: number, y: number): boolean {
    const directHits = tracks.filter((t) => inside(t.box, x, y));
    let target: Track | null = null;
    if (directHits.length > 0) {
      target = directHits.reduce((best, cur) => (area(cur.box) < area(best.box) ? cur : best));
    } else {
      const bodyHits = tracks.filter((t) => inside(SubjectLock.bodyBox(t.box), x, y));
      if (bodyHits.length === 0) return false;
      target = bodyHits.reduce((best, cur) => {
        const cb = center(best.box);
        const cc = center(cur.box);
        return Math.hypot(cc[0] - x, cc[1] - y) < Math.hypot(cb[0] - x, cb[1] - y) ? cur : best;
      });
    }
    this.lock(target, tracks);
    return true;
  }

  lockLargest(tracks: readonly Track[]): boolean {
    if (tracks.length === 0) return false;
    const largest = tracks.reduce((best, cur) => (area(cur.box) > area(best.box) ? cur : best));
    this.lock(largest, tracks);
    return true;
  }

  update(tracks: readonly Track[]): Track | null {
    if (!this.active) return null;
    for (let i = 0; i < tracks.length; i++) {
      const t = tracks[i];
      if (t.id === this.id) {
        if (!this.box) {
          this.box = [t.box[0], t.box[1], t.box[2], t.box[3]];
        } else {
          this.box[0] = t.box[0];
          this.box[1] = t.box[1];
          this.box[2] = t.box[2];
          this.box[3] = t.box[3];
        }
        this.lost = 0;
        this.syncOthers(tracks, t.id);
        return t;
      }
    }
    this.lost += 1;
    if (this.lost > this.maxLost) {
      this.clear();
      return null;
    }
    const cand = this.reacquire(tracks);
    if (cand !== null) {
      this.id = cand.id;
      if (!this.box) {
        this.box = [cand.box[0], cand.box[1], cand.box[2], cand.box[3]];
      } else {
        this.box[0] = cand.box[0];
        this.box[1] = cand.box[1];
        this.box[2] = cand.box[2];
        this.box[3] = cand.box[3];
      }
      this.lost = 0;
      this.syncOthers(tracks, cand.id);
    }
    return cand;
  }

  private reacquire(tracks: readonly Track[]): Track | null {
    const lb = this.box;
    if (!lb) return null;
    const lw = lb[2] - lb[0];
    const lh = lb[3] - lb[1];
    const lc = center(lb);
    const gate = Math.max(lw, lh) * Math.min(2.5, 1.0 + 0.03 * this.lost);
    let best: Track | null = null;
    let bestD = Infinity;
    for (const t of tracks) {
      if (this.others.has(t.id)) continue;
      const ratio = area(t.box) / Math.max(1.0, lw * lh);
      if (ratio < 0.4 || ratio > 2.5) continue;
      const tc = center(t.box);
      const d = Math.hypot(tc[0] - lc[0], tc[1] - lc[1]);
      if ((iou(lb, t.box) >= 0.15 || d <= gate) && d < bestD) {
        best = t;
        bestD = d;
      }
    }
    return best;
  }
}

// --------------------------------------------------------------------------
// 3) Auto-framing: critically damped spring (SmoothDamp) + VirtualCamera
// --------------------------------------------------------------------------
export class SmoothDamp {
  value: number;
  vel = 0.0;
  smoothTime: number;

  constructor(value: number, smoothTime: number) {
    this.value = value;
    this.smoothTime = smoothTime;
  }

  update(target: number, dt: number): number {
    if (dt <= 0) return this.value;
    const omega = 2.0 / Math.max(1e-4, this.smoothTime);
    const x = omega * dt;
    const e = 1.0 / (1.0 + x + 0.48 * x * x + 0.235 * x * x * x);
    const change = this.value - target;
    const temp = (this.vel + omega * change) * dt;
    this.vel = (this.vel - omega * temp) * e;
    let out = target + (change + temp) * e;
    if ((target - this.value > 0) === out > target) {
      out = target;
      this.vel = 0.0;
    }
    this.value = out;
    return out;
  }
}

export interface VirtualCameraOptions {
  smooth?: number;
  fill?: number;
  zoomMax?: number;
  deadzone?: number;
  anchorY?: number;
  zoomMin?: number;
  lead?: number;
}

export class VirtualCamera {
  fw: number;
  fh: number;
  readonly fill: number;
  readonly zoomMax: number;
  readonly zoomMin: number;
  readonly lead: number;
  readonly dz: number;
  readonly anchorY: number;

  private hasPrev = false;
  private prevX = 0.0;
  private prevY = 0.0;
  private sampleDt = 0.0;
  private cropOut = { x: 0, y: 0, w: 16, h: 16 };
  vx = 0.0;
  vy = 0.0;
  base = 1.0;
  user = 1.0;

  cx: SmoothDamp;
  cy: SmoothDamp;
  lz: SmoothDamp;

  constructor(fw: number, fh: number, opts: VirtualCameraOptions = {}) {
    const smooth = opts.smooth ?? 0.30;
    const fill = opts.fill ?? 0.30;
    const zoomMax = opts.zoomMax ?? 3.5;
    const deadzone = opts.deadzone ?? 0.03;
    const anchorY = opts.anchorY ?? 1.0;
    const zoomMin = opts.zoomMin ?? 1.4;
    const lead = opts.lead ?? 0.8;

    this.fw = Math.max(16, fw);
    this.fh = Math.max(16, fh);
    this.fill = fill;
    this.zoomMax = zoomMax;
    this.zoomMin = Math.min(zoomMin, zoomMax);
    this.lead = lead;
    this.dz = deadzone;
    this.anchorY = anchorY;

    this.cx = new SmoothDamp(this.fw / 2, smooth);
    this.cy = new SmoothDamp(this.fh / 2, smooth);
    this.lz = new SmoothDamp(0.0, smooth * 1.8);
  }

  setFrameSize(fw: number, fh: number): void {
    const nextW = Math.max(16, fw);
    const nextH = Math.max(16, fh);
    if (nextW === this.fw && nextH === this.fh) return;
    const sx = nextW / this.fw;
    const sy = nextH / this.fh;
    this.fw = nextW;
    this.fh = nextH;
    this.cx.value *= sx;
    this.cx.vel *= sx;
    this.cy.value *= sy;
    this.cy.vel *= sy;
    if (this.hasPrev) {
      this.prevX *= sx;
      this.prevY *= sy;
    }
  }

  adjust(factor: number): void {
    const base = Math.max(1.0, this.base);
    this.user = clamp(this.user * factor, 1.0 / base, Math.max(1.0, this.zoomMax) / base);
  }

  get zoom(): number {
    return Math.exp(this.lz.value);
  }

  private static soft(cur: number, subj: number, dz: number): number {
    const d = subj - cur;
    return Math.abs(d) <= dz ? cur : subj - Math.sign(d) * dz;
  }

  update(box: Box | null, dt: number): void {
    const fw = this.fw;
    const fh = this.fh;
    let tx: number;
    let ty: number;
    let tz: number;

    if (box === null) {
      tx = fw / 2;
      ty = fh / 2;
      tz = 1.0;
      this.hasPrev = false;
      this.sampleDt = 0.0;
      this.vx = 0.0;
      this.vy = 0.0;
    } else {
      const bw = Math.max(1.0, box[2] - box[0]);
      const bh = Math.max(1.0, box[3] - box[1]);
      const auto = clamp(Math.min((fh * this.fill) / bh, (fw * this.fill) / bw), this.zoomMin, this.zoomMax);
      if (Math.abs(Math.log(auto / this.base)) >= 0.06) {
        this.base = auto;
      }
      tz = clamp(this.base * this.user, 1.0, Math.max(1.0, this.zoomMax));
      const cur = this.zoom;
      const anchor = Math.min(this.anchorY, Math.max(0.5, (0.48 * fh) / tz / bh));
      let bcx = (box[0] + box[2]) / 2;
      let bcy = box[1] + anchor * bh;

      if (dt > 0) {
        this.sampleDt += dt;
        if (!this.hasPrev) {
          this.prevX = bcx;
          this.prevY = bcy;
          this.hasPrev = true;
          this.sampleDt = 0.0;
        } else if (bcx !== this.prevX || bcy !== this.prevY) {
          const effDt = Math.max(dt, this.sampleDt);
          const k = Math.min(1.0, effDt / 0.15);
          this.vx += k * ((bcx - this.prevX) / effDt - this.vx);
          this.vy += k * ((bcy - this.prevY) / effDt - this.vy);
          this.prevX = bcx;
          this.prevY = bcy;
          this.sampleDt = 0.0;
        } else if (this.sampleDt > 0.12) {
          const decay = Math.min(1.0, dt / 0.15);
          this.vx *= 1.0 - decay;
          this.vy *= 1.0 - decay;
        }
      } else if (!this.hasPrev) {
        this.prevX = bcx;
        this.prevY = bcy;
        this.hasPrev = true;
      }

      const ahead = this.lead * this.cx.smoothTime;
      bcx += this.vx * ahead;
      bcy += this.vy * ahead;
      tx = VirtualCamera.soft(this.cx.value, bcx, (this.dz * fw) / cur);
      ty = VirtualCamera.soft(this.cy.value, bcy, (this.dz * fh) / cur);
    }

    const cw = fw / tz;
    const ch = fh / tz;
    tx = clamp(tx, cw / 2, fw - cw / 2);
    ty = clamp(ty, ch / 2, fh - ch / 2);
    this.cx.update(tx, dt);
    this.cy.update(ty, dt);
    this.lz.update(Math.log(tz), dt);
  }

  rect(): Box {
    const z = this.zoom;
    const cw = this.fw / z;
    const ch = this.fh / z;
    const x0 = clamp(this.cx.value - cw / 2, 0, Math.max(0, this.fw - cw));
    const y0 = clamp(this.cy.value - ch / 2, 0, Math.max(0, this.fh - ch));
    const ix0 = Math.trunc(x0);
    const iy0 = Math.trunc(y0);
    return [ix0, iy0, Math.max(ix0 + 16, Math.trunc(x0 + cw)), Math.max(iy0 + 16, Math.trunc(y0 + ch))];
  }

  cropFloat(): { x: number; y: number; w: number; h: number } {
    const z = this.zoom;
    const cw = this.fw / z;
    const ch = this.fh / z;
    this.cropOut.x = clamp(this.cx.value - cw / 2, 0, Math.max(0, this.fw - cw));
    this.cropOut.y = clamp(this.cy.value - ch / 2, 0, Math.max(0, this.fh - ch));
    this.cropOut.w = cw;
    this.cropOut.h = ch;
    return this.cropOut;
  }
}

// --------------------------------------------------------------------------
// 4) PinchZoom: thumb-index spread/pinch with middle/ring/little folded
// --------------------------------------------------------------------------
export class PinchZoom {
  readonly gain: number;
  readonly settle: number;
  count = 0;
  gap: number | null = null;
  engaged = false;

  constructor(gain = 0.9, settle = 3) {
    this.gain = gain;
    this.settle = settle;
  }

  reset(): void {
    this.count = 0;
    this.gap = null;
    this.engaged = false;
  }

  /**
   * Note: points must be in video pixel coordinates (normalized MediaPipe landmarks
   * multiplied by videoWidth / videoHeight) so Euclidean distances are aspect-correct.
   */
  static pose(points: readonly Point2D[]): boolean {
    if (points.length < 21) return false;
    const wrist = points[0];
    const reach = (i: number) => dist2D(points[i], wrist);
    const folded = reach(12) < 1.1 * reach(10) && reach(16) < 1.1 * reach(14) && reach(20) < 1.1 * reach(18);
    return folded && reach(8) > reach(5);
  }

  update(points: readonly Point2D[] | null): number {
    if (!points || !PinchZoom.pose(points)) {
      this.reset();
      return 1.0;
    }
    this.count += 1;
    const palm = Math.max(1e-6, dist2D(points[0], points[9]));
    const gap = Math.max(0.2, dist2D(points[4], points[8]) / palm);
    if (this.gap === null) {
      this.gap = gap;
      return 1.0;
    }
    const smooth = 0.5 * this.gap + 0.5 * gap;
    const step = Math.pow(smooth / this.gap, this.gain);
    this.gap = smooth;
    this.engaged = this.count > this.settle;
    return this.engaged ? step : 1.0;
  }
}
