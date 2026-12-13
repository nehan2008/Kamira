#!/usr/bin/env python3
"""
face_track.py - live face tracking with tap-to-lock and smooth auto-framing.

Only OpenCV + NumPy (no PyTorch / Ultralytics, no ASCII):

    webcam -> YuNet face detector -> FaceTracker (stable ids)
           -> SubjectLock (tap-to-lock) -> VirtualCamera (damped pan/zoom crop) -> framed window

Install:   pip install opencv-python numpy
Run:       python face_track.py          (Windows: py face_track.py)
           Run it from a terminal (PowerShell / cmd / VS Code), not IDLE.

Pinch to zoom (after locking a face): hold up your hand with middle, ring and little fingers folded,
then spread thumb and index to zoom in, or bring them together to zoom out. Open your hand or lower
it and the zoom stays. To zoom further, fold the fingers again and repeat.

Controls (click inside the window):
    left click    lock the face (or the person under the face) you click
    right click   / c   clear the lock; the camera eases back to the wide shot
    l             lock the largest face
    a             auto-framing on / off
    = / -         zoom in / out from the keyboard
    0             reset your zoom
    m             mirror on / off
    h             hide / show the overlay (boxes, picture-in-picture, text)
    q / ESC       quit

The first run downloads the face model (230 KB) and two hand models (about 8 MB) next to this script.

FaceTracker, SubjectLock, SmoothDamp and VirtualCamera are plain math with no OpenCV in them,
and so is PinchZoom, so they port to TypeScript almost line for line. FaceDetector and HandTracker
are OpenCV-specific.
"""
from __future__ import annotations

import argparse
import math
import os
import sys
import threading
import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path

os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")  # OpenCV 5 prints a harmless DNN warning on model load
import cv2  # noqa: E402
import numpy as np  # noqa: E402,F401

WINDOW = "Face Track"
MODEL_NAME = "face_detection_yunet_2023mar.onnx"
MODEL_URLS = (  # opencv_zoo keeps .onnx files in Git LFS, so the first URL (media.*) is the one that works
    f"https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/{MODEL_NAME}",
    f"https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/{MODEL_NAME}",
)


# --------------------------------------------------------------------------
# small helpers
# --------------------------------------------------------------------------
def clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def area(b):
    return max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])


def center(b):
    return ((b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0)


def inside(b, x, y):
    return b[0] <= x <= b[2] and b[1] <= y <= b[3]


def iou(a, b):
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    union = area(a) + area(b) - inter
    return inter / union if union > 0 else 0.0


@dataclass
class Track:
    id: int
    box: tuple  # (x1, y1, x2, y2) in full-frame pixels
    conf: float


# --------------------------------------------------------------------------
# 1) FaceTracker: stable ids + smoothed boxes from raw per-frame detections
# --------------------------------------------------------------------------
class FaceTracker:
    """
    Greedy association of detections to existing tracks (IoU first, then centre distance for
    fast movers). Each matched box is smoothed (EMA) so detector jitter doesn't reach the camera.
    """

    def __init__(self, max_age=15, alpha=0.6):
        self.tracks = {}  # id -> {"box", "conf", "miss"}
        self.next_id = 1
        self.max_age = max_age  # frames a track survives without a detection
        self.alpha = alpha      # weight of the new measurement (1 = no smoothing)

    @staticmethod
    def _score(a, b):
        v = iou(a, b)
        if v >= 0.15:
            return 1.0 + v
        gate = 1.2 * max(a[2] - a[0], a[3] - a[1])
        (ax, ay), (bx, by) = center(a), center(b)
        d = math.hypot(ax - bx, ay - by)
        if d >= gate or not 0.4 <= area(b) / max(1.0, area(a)) <= 2.5:
            return 0.0
        return 0.5 * (1.0 - d / gate) + 1e-6

    def update(self, dets):
        """dets: list of (box, conf). Returns the Tracks seen in this frame."""
        pairs = []
        for tid, tr in self.tracks.items():
            for j, (b, _) in enumerate(dets):
                s = self._score(tr["box"], b)
                if s > 0:
                    pairs.append((s, tid, j))
        pairs.sort(reverse=True)
        used_t, used_d = set(), set()
        for _, tid, j in pairs:
            if tid in used_t or j in used_d:
                continue
            used_t.add(tid)
            used_d.add(j)
            tr, (b, c) = self.tracks[tid], dets[j]
            a = self.alpha
            tr["box"] = tuple(a * n + (1 - a) * o for n, o in zip(b, tr["box"]))
            tr["conf"], tr["miss"] = c, 0
        for j, (b, c) in enumerate(dets):
            if j not in used_d:
                self.tracks[self.next_id] = {"box": b, "conf": c, "miss": 0}
                used_t.add(self.next_id)
                self.next_id += 1
        for tid in list(self.tracks):
            if tid not in used_t:
                self.tracks[tid]["miss"] += 1
                if self.tracks[tid]["miss"] > self.max_age:
                    del self.tracks[tid]
        return [Track(tid, tr["box"], tr["conf"]) for tid, tr in self.tracks.items() if tr["miss"] == 0]


# --------------------------------------------------------------------------
# 2) Tap-to-lock: remembers ONE face, survives short dropouts and id changes
# --------------------------------------------------------------------------
class SubjectLock:
    """
    Holds the locked subject. Matches by track id; if the id vanishes (face lost for a while,
    tracker issued a new id) it re-acquires a new face near the last known box. Ids that were on
    screen beside the subject are other people and can never be taken over.
    """

    def __init__(self, max_lost=150):
        self.id = None
        self.box = None
        self.lost = 0  # detection passes since the subject was last seen
        self.max_lost = max_lost
        self.others = set()

    @property
    def active(self):
        return self.box is not None

    def clear(self):
        self.id, self.box, self.lost = None, None, 0
        self.others = set()

    def lock(self, t: Track, tracks=()):
        self.id, self.box, self.lost = t.id, t.box, 0
        self.others = {o.id for o in tracks if o.id != t.id}

    @staticmethod
    def _body(b):
        """Where a person's body is, given their face: tapping the shirt should work too."""
        w, h = b[2] - b[0], b[3] - b[1]
        return (b[0] - 0.75 * w, b[1] - 0.5 * h, b[2] + 0.75 * w, b[3] + 3.5 * h)

    def lock_at(self, tracks, x, y) -> bool:
        hits = [t for t in tracks if inside(t.box, x, y)]
        if hits:
            t = min(hits, key=lambda t: area(t.box))
        else:
            hits = [t for t in tracks if inside(self._body(t.box), x, y)]
            if not hits:
                return False
            t = min(hits, key=lambda t: math.hypot(center(t.box)[0] - x, center(t.box)[1] - y))
        self.lock(t, tracks)
        return True

    def lock_largest(self, tracks) -> bool:
        if not tracks:
            return False
        self.lock(max(tracks, key=lambda t: area(t.box)), tracks)
        return True

    def update(self, tracks):
        """Call once per detection pass. Returns the matched Track or None."""
        if not self.active:
            return None
        for t in tracks:
            if t.id == self.id:
                self.box, self.lost = t.box, 0
                self.others = {o.id for o in tracks if o.id != t.id}
                return t
        self.lost += 1
        if self.lost > self.max_lost:
            self.clear()
            return None
        cand = self._reacquire(tracks)
        if cand is not None:
            self.id, self.box, self.lost = cand.id, cand.box, 0
            self.others = {o.id for o in tracks if o.id != cand.id}
        return cand

    def _reacquire(self, tracks):
        lb = self.box
        lw, lh = lb[2] - lb[0], lb[3] - lb[1]
        lc = center(lb)
        gate = max(lw, lh) * min(2.5, 1.0 + 0.03 * self.lost)
        best, best_d = None, float("inf")
        for t in tracks:
            if t.id in self.others:
                continue
            if not 0.4 <= area(t.box) / max(1.0, lw * lh) <= 2.5:
                continue
            tc = center(t.box)
            d = math.hypot(tc[0] - lc[0], tc[1] - lc[1])
            if (iou(lb, t.box) >= 0.15 or d <= gate) and d < best_d:
                best, best_d = t, d
        return best


# --------------------------------------------------------------------------
# 3) Auto-framing: critically damped spring (Unity SmoothDamp) + soft deadzone
# --------------------------------------------------------------------------
class SmoothDamp:
    """Time-based critically damped spring: feels the same at any FPS and never overshoots."""

    def __init__(self, value, smooth_time):
        self.value = float(value)
        self.vel = 0.0
        self.smooth_time = smooth_time

    def update(self, target, dt):
        if dt <= 0:
            return self.value
        omega = 2.0 / max(1e-4, self.smooth_time)
        x = omega * dt
        e = 1.0 / (1.0 + x + 0.48 * x * x + 0.235 * x * x * x)
        change = self.value - target
        temp = (self.vel + omega * change) * dt
        self.vel = (self.vel - omega * temp) * e
        out = target + (change + temp) * e
        if (target - self.value > 0) == (out > target):  # overshoot guard
            out, self.vel = target, 0.0
        self.value = out
        return out


class VirtualCamera:
    """
    A crop window over the full frame that eases toward the subject. Pan (cx, cy) and
    log-zoom are separate springs; zoom is slightly lazier than pan, which reads as "gimbal".
    fill     = how much of the crop height the face should take (0.30 -> head and shoulders)
    anchor_y = which point of the face box the crop centres on (0.5 = face centre,
               1.0 = a little below, so the face sits in the upper third)
    """

    def __init__(self, fw, fh, smooth=0.30, fill=0.30, zoom_max=3.5, deadzone=0.03, anchor_y=1.0,
                 zoom_min=1.4, lead=0.8):
        self.fw, self.fh = fw, fh
        self.fill, self.zoom_max = fill, zoom_max
        # zoom_min > 1 keeps spare picture around the crop while following; at 1.0 there is nothing to pan into
        self.zoom_min, self.lead = min(zoom_min, zoom_max), lead
        self.prev, self.vx, self.vy = None, 0.0, 0.0
        self.dz, self.anchor_y = deadzone, anchor_y
        self.base = 1.0   # automatic zoom, before the user's pinch
        self.user = 1.0   # pinch / keyboard multiplier
        self.cx = SmoothDamp(fw / 2, smooth)
        self.cy = SmoothDamp(fh / 2, smooth)
        self.lz = SmoothDamp(0.0, smooth * 1.8)  # log(zoom)

    def adjust(self, factor):
        """Multiply the user's zoom, without letting it wind up past what the camera can show."""
        base = max(1.0, self.base)
        self.user = clamp(self.user * factor, 1.0 / base, max(1.0, self.zoom_max) / base)

    @property
    def zoom(self):
        return math.exp(self.lz.value)

    @staticmethod
    def _soft(cur, subj, dz):
        """Subject may drift +-dz from the centre before the camera moves; then it follows smoothly."""
        d = subj - cur
        return cur if abs(d) <= dz else subj - math.copysign(dz, d)

    def update(self, box, dt):
        fw, fh = self.fw, self.fh
        if box is None:  # no subject -> ease back to the wide shot
            tx, ty, tz = fw / 2, fh / 2, 1.0
            self.prev, self.vx, self.vy = None, 0.0, 0.0
        else:
            bw, bh = max(1.0, box[2] - box[0]), max(1.0, box[3] - box[1])
            auto = clamp(min(fh * self.fill / bh, fw * self.fill / bw), self.zoom_min, self.zoom_max)
            if abs(math.log(auto / self.base)) >= 0.06:  # zoom hysteresis: ignore small size jitter
                self.base = auto
            tz = clamp(self.base * self.user, 1.0, max(1.0, self.zoom_max))
            cur = self.zoom
            # zoomed in by the user -> slide the aim to the middle of the face so it isn't cut off
            anchor = min(self.anchor_y, max(0.5, 0.48 * fh / tz / bh))
            bcx, bcy = (box[0] + box[2]) / 2, box[1] + anchor * bh
            # aim slightly ahead of a moving subject so the spring doesn't trail behind
            if self.prev is not None and dt > 0:
                k = min(1.0, dt / 0.15)
                self.vx += k * ((bcx - self.prev[0]) / dt - self.vx)
                self.vy += k * ((bcy - self.prev[1]) / dt - self.vy)
            self.prev = (bcx, bcy)
            ahead = self.lead * self.cx.smooth_time
            bcx += self.vx * ahead
            bcy += self.vy * ahead
            tx = self._soft(self.cx.value, bcx, self.dz * fw / cur)
            ty = self._soft(self.cy.value, bcy, self.dz * fh / cur)
        cw, ch = fw / tz, fh / tz  # keep the target crop inside the frame
        tx, ty = clamp(tx, cw / 2, fw - cw / 2), clamp(ty, ch / 2, fh - ch / 2)
        self.cx.update(tx, dt)
        self.cy.update(ty, dt)
        self.lz.update(math.log(tz), dt)

    def rect(self):
        z = self.zoom
        cw, ch = self.fw / z, self.fh / z
        x0 = clamp(self.cx.value - cw / 2, 0, self.fw - cw)
        y0 = clamp(self.cy.value - ch / 2, 0, self.fh - ch)
        return int(x0), int(y0), max(int(x0) + 16, int(x0 + cw)), max(int(y0) + 16, int(y0 + ch))


# --------------------------------------------------------------------------
# detector + capture
# --------------------------------------------------------------------------
def ensure_model(path: Path, urls=MODEL_URLS):
    """Fetch a model file once. Plain print lines only (no progress bar; IDLE can't draw them)."""
    if path.exists() and path.stat().st_size > 100_000:
        return
    tmp = Path(str(path) + ".part")
    for url in urls:
        try:
            print(f"Downloading {path.name} (first run only) ...", flush=True)
            with urllib.request.urlopen(url, timeout=30) as r, open(tmp, "wb") as f:
                total = int(r.headers.get("Content-Length") or 0)
                data = r.read()
                f.write(data)
            if len(data) < 100_000 or (total and len(data) != total):
                raise OSError(f"bad download ({len(data)} bytes)")  # e.g. an LFS pointer file
            os.replace(tmp, path)
            print(f"  done ({len(data) // 1024} KB)", flush=True)
            return
        except Exception as e:
            print(f"  failed: {e}", flush=True)
            tmp.unlink(missing_ok=True)
    sys.exit(f"Could not download a model. Download this file in a browser:\n  {urls[0]}\n"
             f"and save it as:\n  {path}")


class FaceDetector:
    """OpenCV YuNet. Runs on a downscaled copy of the frame, so it stays fast on any laptop CPU."""

    def __init__(self, model_path, det_width=320, score=0.6):
        if not hasattr(cv2, "FaceDetectorYN"):
            sys.exit("Your OpenCV is too old for FaceDetectorYN. Run:  pip install -U opencv-python")
        ensure_model(model_path)
        self.det = cv2.FaceDetectorYN.create(str(model_path), "", (320, 320), score, 0.3, 500)
        self.det_width, self.size = det_width, None

    def near(self, frame, box, dets):
        """
        Second pass on a window around the locked face. A face far from the camera is only a few
        pixels wide in the downscaled full frame; cut out its surroundings and it is large again.
        """
        h, w = frame.shape[:2]
        side = max(160.0, 5.0 * max(box[2] - box[0], box[3] - box[1]))
        cx, cy = center(box)
        x0, y0 = int(clamp(cx - side / 2, 0, max(0, w - side))), int(clamp(cy - side / 2, 0, max(0, h - side)))
        found = [((b[0] + x0, b[1] + y0, b[2] + x0, b[3] + y0), c)
                 for b, c in self(frame[y0:int(y0 + side), x0:int(x0 + side)])]
        return found + [d for d in dets if all(iou(d[0], f[0]) < 0.3 for f in found)]

    def __call__(self, frame):
        h, w = frame.shape[:2]
        s = min(1.0, self.det_width / w)
        small = cv2.resize(frame, (max(1, int(w * s)), max(1, int(h * s))), interpolation=cv2.INTER_AREA) if s < 1 else frame
        size = (small.shape[1], small.shape[0])
        if size != self.size:
            self.det.setInputSize(size)
            self.size = size
        _, faces = self.det.detect(small)
        out = []
        if faces is not None:
            for f in faces:  # x, y, w, h, 5 landmarks (10 values), score
                x, y, bw, bh = (float(v) / s for v in f[:4])
                box = (clamp(x, 0, w), clamp(y, 0, h), clamp(x + bw, 0, w), clamp(y + bh, 0, h))
                if area(box) > 16:
                    out.append((box, float(f[14])))
        return out


HAND_MODELS = tuple(
    (name, f"https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/{folder}/{name}")
    for folder, name in (("palm_detection_mediapipe", "palm_detection_mediapipe_2023feb.onnx"),
                         ("handpose_estimation_mediapipe", "handpose_estimation_mediapipe_2023feb.onnx")))
PALM_IDS = [0, 5, 9, 13, 17, 1, 2]  # which of the 21 hand landmarks are the 7 palm points


class HandTracker:
    """
    One hand, 21 landmarks, using the MediaPipe models from opencv_zoo through cv2.dnn.
    The palm detector finds a hand; after that each frame's landmarks say where to look next,
    so the palm detector only runs while there is no hand.
    """

    def __init__(self, folder, every=3):
        nets = []
        for name, url in HAND_MODELS:
            ensure_model(Path(folder) / name, (url,))
            nets.append(cv2.dnn.readNet(str(Path(folder) / name)))
        self.palm_net, self.hand_net = nets
        # palm detector anchors: a 24x24 grid with 2 per cell, then a 12x12 grid with 6 per cell
        self.anchors = np.array([((x + 0.5) / n, (y + 0.5) / n) for n, k in ((24, 2), (12, 6))
                                 for y in range(n) for x in range(n) for _ in range(k)], np.float32)
        self.every, self.tick, self.points = every, 0, None

    @staticmethod
    def _forward(net, img):
        net.setInput((cv2.cvtColor(img, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0)[None])
        return net.forward(net.getUnconnectedOutLayersNames())

    def _find_palm(self, frame):
        h, w = frame.shape[:2]
        side = max(h, w)
        left, top = (side - w) // 2, (side - h) // 2
        square = cv2.copyMakeBorder(frame, top, side - h - top, left, side - w - left, cv2.BORDER_CONSTANT)
        out = self._forward(self.palm_net, cv2.resize(square, (192, 192)))
        raw = next(o for o in out if o.shape[-1] == 18)[0]
        score = next(o for o in out if o.shape[-1] == 1)[0, :, 0]
        i = int(np.argmax(score))
        if score[i] < 0.0:  # logit 0 = probability 0.5
            return None
        pts = raw[i, 4:].reshape(7, 2) / 192.0 + self.anchors[i]
        return pts * side - (left, top)

    def _landmarks(self, frame, palm):
        """palm: the 7 palm points. Cuts out an upright square around the hand and reads 21 points."""
        up = palm[2] - palm[0]  # wrist -> middle knuckle
        up = up / max(1e-6, float(np.linalg.norm(up)))
        rot = np.array([[-up[1], up[0]], [-up[0], -up[1]]], np.float32)  # image -> upright hand
        q = palm @ rot.T
        lo, hi = q.min(0), q.max(0)
        mid, size = (lo + hi) / 2, float((hi - lo).max())
        if size < 8:
            return None
        mid[1] -= 0.4 * (hi[1] - lo[1])  # towards the fingers
        scale = 224.0 / (3.0 * size)
        m = np.hstack([rot * scale, (112.0 - mid * scale)[:, None]]).astype(np.float32)
        out = self._forward(self.hand_net, cv2.warpAffine(frame, m, (224, 224)))
        if float(out[1].ravel()[0]) < 0.7:
            return None
        inv = cv2.invertAffineTransform(m)
        pts = out[0].reshape(21, 3)[:, :2].astype(np.float32)
        return pts @ inv[:, :2].T + inv[:, 2]

    def __call__(self, frame):
        """Returns a (21, 2) array in frame pixels, or None."""
        self.tick += 1
        palm = None
        if self.points is not None:
            palm = self.points[PALM_IDS]
        elif self.tick % self.every == 0:
            palm = self._find_palm(frame)
        self.points = None if palm is None else self._landmarks(frame, palm)
        return self.points


class PinchZoom:
    """
    Turns hand landmarks into zoom steps. Works like a phone: only the CHANGE in the thumb-index
    gap counts, and only while the other three fingers are folded (so waving or talking with your
    hands does nothing).
    """

    def __init__(self, gain=0.9, settle=3):
        self.gain, self.settle = gain, settle
        self.count, self.gap = 0, None
        self.engaged = False

    @staticmethod
    def pose(points):
        def reach(i):
            return math.dist(points[i], points[0])  # distance from the wrist
        folded = all(reach(tip) < 1.1 * reach(tip - 2) for tip in (12, 16, 20))
        return folded and reach(8) > reach(5)  # index not curled into a fist

    def update(self, points) -> float:
        """Returns the factor to multiply the zoom by this frame (1.0 = no change)."""
        if points is None or not self.pose(points):
            self.count, self.gap, self.engaged = 0, None, False
            return 1.0
        self.count += 1
        palm = max(1e-6, math.dist(points[0], points[9]))  # makes it independent of distance to camera
        gap = max(0.2, math.dist(points[4], points[8]) / palm)
        if self.gap is None:
            self.gap = gap
            return 1.0
        smooth = 0.5 * self.gap + 0.5 * gap
        step = (smooth / self.gap) ** self.gain
        self.gap = smooth
        self.engaged = self.count > self.settle
        return step if self.engaged else 1.0


class Source:
    """Webcam (threaded: always the newest frame, low latency) or a video file."""

    def __init__(self, src, width, height):
        self.is_cam = src.isdigit()
        if self.is_cam:
            idx = int(src)
            self.cap = cv2.VideoCapture(idx, cv2.CAP_DSHOW) if os.name == "nt" else cv2.VideoCapture(idx)
            if not self.cap.isOpened():
                self.cap = cv2.VideoCapture(idx)
        else:
            self.cap = cv2.VideoCapture(src)
        if not self.cap.isOpened():
            sys.exit(f"Cannot open source: {src}")
        if self.is_cam:
            self.cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))  # more fps at 720p on most webcams
            self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, width)
            self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, height)
        self.fps = self.cap.get(cv2.CAP_PROP_FPS) or 30.0
        if not 1 < self.fps < 240:
            self.fps = 30.0
        self._cond, self._seq, self._ok, self._frame, self._alive = threading.Condition(), 0, True, None, True
        self._thread = None
        if self.is_cam:
            self._thread = threading.Thread(target=self._run, daemon=True)
            self._thread.start()
        ok, f = self.read()
        if not ok:
            sys.exit("Could not read a first frame from the camera.")
        self.first = f
        self.fh, self.fw = f.shape[:2]

    def _run(self):
        while self._alive:
            ok, f = self.cap.read()
            with self._cond:
                self._ok, self._frame, self._seq = ok, f, self._seq + 1
                self._cond.notify_all()
            if not ok:
                break

    def read(self):
        if not self.is_cam:
            return self.cap.read()
        with self._cond:
            seq = self._seq
            self._cond.wait_for(lambda: self._seq != seq, timeout=2.0)
            return self._ok and self._frame is not None, self._frame

    def release(self):
        self._alive = False
        if self._thread:
            self._thread.join(timeout=1.0)
        self.cap.release()


# --------------------------------------------------------------------------
# drawing + click mapping
# --------------------------------------------------------------------------
def put(img, text, org, color=(255, 255, 255), scale=0.5):
    # One text pass on a dark backing box (an outline pass + fill pass misaligns on OpenCV 5.x).
    (w, h), base = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, scale, 1)
    x, y = int(org[0]), int(org[1])
    cv2.rectangle(img, (x - 2, y - h - 3), (x + w + 2, y + base + 1), (0, 0, 0), -1)
    cv2.putText(img, text, (x, y), cv2.FONT_HERSHEY_SIMPLEX, scale, color, 1, cv2.LINE_AA)


def view_to_frame(view, x, y, fw, fh):
    """Window pixel (x, y) -> full-frame coordinates, using the layout of the last drawn image."""
    if view["pip"]:
        px, py, pw, ph = view["pip"]
        if px <= x < px + pw and py <= y < py + ph:
            return (x - px) * fw / pw, (y - py) * fh / ph
    x0, y0, x1, y1 = view["crop"]
    ow, oh = view["out"]
    return x0 + x * (x1 - x0) / ow, y0 + y * (y1 - y0) / oh


def render(frame, crop, tracks, lock, status, fps, auto, overlay, out_w):
    fh, fw = frame.shape[:2]
    x0, y0, x1, y1 = crop
    out_h = round(out_w * fh / fw)
    out = cv2.resize(frame[y0:y1, x0:x1], (out_w, out_h), interpolation=cv2.INTER_LINEAR)
    view = {"crop": crop, "out": (out_w, out_h), "pip": None}
    if not overlay:
        return out, view
    sx, sy = out_w / (x1 - x0), out_h / (y1 - y0)
    for t in tracks:
        locked = lock.active and t.id == lock.id
        col = (80, 255, 80) if locked else (200, 200, 200)
        p1 = (int((t.box[0] - x0) * sx), int((t.box[1] - y0) * sy))
        p2 = (int((t.box[2] - x0) * sx), int((t.box[3] - y0) * sy))
        cv2.rectangle(out, p1, p2, col, 3 if locked else 1)
        put(out, f"#{t.id}", (p1[0] + 2, max(16, p1[1] - 6)), col, 0.45)
    # picture-in-picture: the whole camera view with the crop window drawn on it
    pw = max(160, out_w // 4)
    ph = round(pw * fh / fw)
    boxes = [((t.box[0] - x0) * sx, (t.box[1] - y0) * sy, (t.box[2] - x0) * sx, (t.box[3] - y0) * sy) for t in tracks]
    corners = [(out_w - pw - 8, 8), (out_w - pw - 8, out_h - ph - 8)]  # top-right, else bottom-right

    def covers_a_face(c):
        return any(not (b[2] < c[0] or b[0] > c[0] + pw or b[3] < c[1] or b[1] > c[1] + ph) for b in boxes)

    px, py = next((c for c in corners if not covers_a_face(c)), corners[0])  # never hide a face if avoidable
    thumb = cv2.resize(frame, (pw, ph), interpolation=cv2.INTER_AREA)
    k = pw / fw
    for t in tracks:
        locked = lock.active and t.id == lock.id
        cv2.rectangle(thumb, (int(t.box[0] * k), int(t.box[1] * k)), (int(t.box[2] * k), int(t.box[3] * k)),
                      (80, 255, 80) if locked else (200, 200, 200), 2 if locked else 1)
    cv2.rectangle(thumb, (int(x0 * k), int(y0 * k)), (int(x1 * k), int(y1 * k)), (0, 220, 255), 1)
    cv2.rectangle(thumb, (0, 0), (pw - 1, ph - 1), (255, 255, 255), 1)
    out[py:py + ph, px:px + pw] = thumb
    view["pip"] = (px, py, pw, ph)
    put(out, f"{status}   fps {fps:4.1f}   auto-frame {'ON' if auto else 'OFF'}", (8, 20))
    put(out, "click: lock | right-click/c: clear | l: largest | pinch or =/-: zoom | a: auto | m: mirror | h: hide | q: quit",
        (8, out_h - 10), (200, 200, 200), 0.4)
    return out, view


# --------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------
def parse_args():
    p = argparse.ArgumentParser(description="Live face tracking + tap-to-lock + auto-framing")
    p.add_argument("--source", default="0", help="camera index or video file (default 0)")
    p.add_argument("--width", type=int, default=1280, help="requested camera width (a sharper source = a sharper zoom)")
    p.add_argument("--height", type=int, default=720, help="requested camera height")
    p.add_argument("--no-mirror", action="store_true", help="don't mirror the webcam image")
    p.add_argument("--model", default=str(Path(__file__).resolve().parent / MODEL_NAME), help="path to the YuNet .onnx")
    p.add_argument("--det-width", type=int, default=320, help="detector input width; 320 is fast, 480-640 finds smaller faces")
    p.add_argument("--score", type=float, default=0.6, help="face confidence threshold")
    p.add_argument("--detect-every", type=int, default=1, help="run the detector every N frames (2-3 = lighter)")
    # framing
    p.add_argument("--smooth", type=float, default=0.30, help="camera smooth time in s (0.2 snappy, 0.6 lazy)")
    p.add_argument("--fill", type=float, default=0.30, help="face height as a fraction of the crop (0.2 wide, 0.4 tight)")
    p.add_argument("--anchor-y", type=float, default=1.0, help="crop centre on the face box: 0.5 centred, 1.0 face in upper third")
    p.add_argument("--zoom-max", type=float, default=3.5, help="most it will zoom in when you step back")
    p.add_argument("--zoom-min", type=float, default=1.4, help="zoom while following; higher = more side-to-side travel, tighter view")
    p.add_argument("--lead", type=float, default=0.8, help="how far it aims ahead of your motion (0 = off)")
    p.add_argument("--deadzone", type=float, default=0.03, help="drift allowed before the camera moves (fraction of crop)")
    p.add_argument("--hold", type=int, default=30, help="detections to keep framing after losing the face")
    p.add_argument("--max-lost", type=int, default=150, help="detections before the lock is dropped")
    p.add_argument("--autolock", action="store_true", help="lock the largest face automatically")
    p.add_argument("--max-width", type=int, default=960, help="max width of the output window")
    p.add_argument("--no-hand", action="store_true", help="turn pinch-to-zoom off (lighter)")
    # testing
    p.add_argument("--no-display", action="store_true", help="no window (testing / servers)")
    p.add_argument("--max-frames", type=int, default=0)
    p.add_argument("--dump-dir", default=None, help="save the framed output as PNGs here")
    p.add_argument("--dump-every", type=int, default=30)
    p.add_argument("--trace", default=None, help="write a per-frame CSV (box, crop, zoom) for tuning")
    p.add_argument("--lock-at", default=None, help="X,Y full-frame pixel to lock on the first frame that has a face (testing)")
    return p.parse_args()


def main():
    if "idlelib.run" in sys.modules:
        print("Running inside IDLE: this works, but a terminal (PowerShell / cmd / VS Code) is a better "
              "place for a live camera script.", flush=True)
    a = parse_args()
    src = Source(a.source, a.width, a.height)
    fw, fh = src.fw, src.fh
    detector = FaceDetector(Path(a.model), a.det_width, a.score)
    tracker = FaceTracker()
    hands, pinch, hand = None, PinchZoom(), None
    if not a.no_hand:
        try:
            hands = HandTracker(Path(a.model).resolve().parent)
        except (SystemExit, cv2.error) as e:
            print(f"Pinch zoom is off: {e}", flush=True)
    lock = SubjectLock(a.max_lost)
    cam = VirtualCamera(fw, fh, a.smooth, a.fill, a.zoom_max, a.deadzone, a.anchor_y, a.zoom_min, a.lead)
    out_w = min(fw, a.max_width)
    mirror = src.is_cam and not a.no_mirror
    show = not a.no_display
    ui = {"click": None, "clear": False}
    view = {"crop": (0, 0, fw, fh), "out": (out_w, round(out_w * fh / fw)), "pip": None}
    auto, overlay = True, True
    lock_at = tuple(float(v) for v in a.lock_at.split(",")) if a.lock_at else None

    if show:
        try:
            cv2.namedWindow(WINDOW)
        except cv2.error:
            sys.exit("This OpenCV build has no window support (probably opencv-python-headless).\n"
                     "Fix:  pip uninstall -y opencv-python-headless  then  pip install opencv-python")
        cv2.setMouseCallback(WINDOW, lambda e, x, y, f, p: (
            ui.update(click=(x, y)) if e == cv2.EVENT_LBUTTONDOWN else
            ui.update(clear=True) if e == cv2.EVENT_RBUTTONDOWN else None))
    if a.dump_dir:
        Path(a.dump_dir).mkdir(parents=True, exist_ok=True)
    trace = open(a.trace, "w") if a.trace else None
    if trace:
        trace.write("frame,lock_id,lost,bx1,by1,bx2,by2,cx0,cy0,cx1,cy1,zoom\n")

    tracks, msg, prev_state = [], "", None
    frame, n, t_prev, fps, lock_frames = src.first, 0, time.perf_counter(), 0.0, 0
    t_loop0 = time.perf_counter()
    while True:
        if n > 0:
            ok, frame = src.read()
            if not ok:
                break
        n += 1
        if mirror:
            frame = cv2.flip(frame, 1)
        now = time.perf_counter()
        wall_dt = clamp(now - t_prev, 0.001, 0.1)
        t_prev = now
        if n > 1:  # frame 1 only measures start-up, so it must not seed the FPS average
            fps = 1 / wall_dt if fps == 0 else 0.9 * fps + 0.1 / wall_dt
        dt = wall_dt if src.is_cam else 1.0 / src.fps

        # --- detect + track (optionally every Nth frame) ---
        if (n - 1) % a.detect_every == 0:
            dets = detector(frame)
            if lock.active:
                b = lock.box
                missed = not any(iou(b, d[0]) > 0.3 for d in dets)
                if missed or (b[2] - b[0]) * min(1.0, a.det_width / fw) < 40:
                    dets = detector.near(frame, b, dets)
            tracks = tracker.update(dets)
            if a.autolock and not lock.active and tracks:
                lock.lock_largest(tracks)
            if lock_at and not lock.active and tracks and lock.lock_at(tracks, *lock_at):
                lock_at = None
            lock.update(tracks)

        # --- UI events (window pixels -> frame pixels via the layout the user last saw) ---
        if ui["click"] is not None:
            x, y = view_to_frame(view, *ui["click"], fw, fh)
            ui["click"] = None
            msg = "" if lock.lock_at(tracks, x, y) else "no face there"
        if ui["clear"]:
            ui["clear"] = False
            lock.clear()

        # --- pinch to zoom (only while a face is locked) ---
        hand = hands(frame) if hands and lock.active else None
        cam.adjust(pinch.update(hand))
        if not lock.active:
            cam.user = 1.0

        # --- camera ---
        following = auto and lock.active and lock.lost <= a.hold
        cam.update(lock.box if following else None, dt)
        crop = cam.rect()

        state = ("locked", lock.id) if lock.active and lock.lost == 0 else ("searching", lock.id) if lock.active else ("idle", None)
        if state != prev_state:
            print({"locked": f"Locked on face #{lock.id}", "searching": f"Lost face #{lock.id}, searching ...",
                   "idle": "No lock. Click a face to lock it."}[state[0]], flush=True)
            prev_state = state
        status = (msg or f"click a face to lock ({len(tracks)} seen)") if not lock.active else (
            f"LOCKED #{lock.id}  zoom {cam.zoom:.1f}x" + ("  PINCH" if pinch.engaged else "  hand seen" if hand is not None else "") if lock.lost == 0 else f"searching ({lock.lost})")
        lock_frames += lock.active and lock.lost == 0

        if show or a.dump_dir:
            out, view = render(frame, crop, tracks, lock, status, fps, auto, overlay, out_w)
            if overlay and hand is not None:  # show what the hand tracker sees
                x0, y0, x1, y1 = crop
                pts = [(int((x - x0) * out.shape[1] / (x1 - x0)), int((y - y0) * out.shape[0] / (y1 - y0))) for x, y in hand]
                col = (0, 220, 255) if pinch.engaged else (200, 200, 200)
                for pt in pts:
                    cv2.circle(out, pt, 3, col, -1)
                cv2.line(out, pts[4], pts[8], col, 2)
        if show:
            cv2.imshow(WINDOW, out)
            k = cv2.waitKey(1) & 0xFF
            if k in (ord("q"), 27):
                break
            elif k == ord("c"):
                lock.clear()
            elif k == ord("l"):
                lock.lock_largest(tracks)
            elif k == ord("a"):
                auto = not auto
            elif k == ord("m") and src.is_cam:
                mirror = not mirror
            elif k in (ord("="), ord("+")) and lock.active:
                cam.adjust(1.15)
            elif k == ord("-") and lock.active:
                cam.adjust(1 / 1.15)
            elif k == ord("0"):
                cam.user = 1.0
            elif k == ord("h"):
                overlay = not overlay
            try:
                if n > 5 and cv2.getWindowProperty(WINDOW, cv2.WND_PROP_VISIBLE) < 1:  # window closed with the X
                    break
            except cv2.error:
                break
        if a.dump_dir and n % a.dump_every == 1:
            cv2.imwrite(os.path.join(a.dump_dir, f"framed_{n:05d}.png"), out)
        if trace:
            b = lock.box or (-1, -1, -1, -1)
            trace.write(f"{n},{lock.id if lock.active else -1},{lock.lost},"
                        f"{b[0]:.1f},{b[1]:.1f},{b[2]:.1f},{b[3]:.1f},{crop[0]},{crop[1]},{crop[2]},{crop[3]},{cam.zoom:.3f}\n")
        if a.max_frames and n >= a.max_frames:
            break

    elapsed = time.perf_counter() - t_loop0
    print(f"\n{n} frames in {elapsed:.1f}s ({n / max(elapsed, 1e-6):.1f} fps), "
          f"locked on {lock_frames} frames, final zoom {cam.zoom:.2f}x")
    src.release()
    if trace:
        trace.close()
    if show:
        cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
