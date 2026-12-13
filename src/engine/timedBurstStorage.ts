export type TimedBurstStatus =
  | 'idle'
  | 'preparing'
  | 'countdown'
  | 'capturing'
  | 'paused'
  | 'saving'
  | 'generating'
  | 'completed'
  | 'interrupted'
  | 'error';

export type TimedBurstFps = 5 | 10 | 15 | 24 | 30;
export type TimedBurstFlashBehavior = 'off' | 'auto' | 'on';

export interface TimedBurstConfig {
  intervalSec: number; // 1..60s
  frameCount: number; // 10..600 (used when unlimited === false)
  unlimited: boolean;
  playbackFps: TimedBurstFps;
  keepScreenAwake: boolean;
  captureSound: boolean;
  flashBehavior: TimedBurstFlashBehavior;
}

export interface TimedBurstSession {
  id: string;
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  config: TimedBurstConfig;
  status: TimedBurstStatus;
  capturedCount: number;
  frameTimestamps: number[];
  width: number;
  height: number;
  facingMode: 'user' | 'environment';
  filmMode: string;
  errorMessage: string | null;
  activeElapsedMs: number;
  resumedIntervalPending?: boolean;
}

export interface TimedBurstFrameRecord {
  key: string; // `${sessionId}::${String(index).padStart(6, '0')}`
  sessionId: string;
  index: number; // 1-based sequential index
  filename: string; // e.g. frame_000001.jpg
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  timestampMs: number;
  monotonicMs: number;
  targetMs: number;
  driftMs: number;
}

export interface PersistedTimedBurstVideo {
  id: string;
  sessionId: string;
  filename: string;
  mimeType: string;
  blob: Blob;
  createdAt: number;
  width: number;
  height: number;
  sizeBytes: number;
  totalFrames: number;
  intervalSec: number;
  playbackFps: number;
  actualCaptureDurationSec: number;
  videoDurationSec: number;
  encoderMethod: string;
  filmCode: string;
}

export const TIMED_BURST_INTERVAL_PRESETS = [1, 2, 3, 5, 10, 15, 30, 60] as const;
export const TIMED_BURST_FRAME_PRESETS = [10, 25, 50, 100, 200, 300, 600] as const;
export const TIMED_BURST_FPS_PRESETS: readonly TimedBurstFps[] = [5, 10, 15, 24, 30] as const;

export const TIMED_BURST_MIN_INTERVAL_SEC = 1;
export const TIMED_BURST_MAX_INTERVAL_SEC = 60;
export const TIMED_BURST_MIN_FRAMES = 10;
export const TIMED_BURST_MAX_FRAMES = 600;

export const TIMED_BURST_CONFIG_STORAGE_KEY = 'kamira_timed_burst_config_v1';
const DB_NAME = 'kamira_timed_burst_db';
const DB_VERSION = 1;
const STORE_SESSIONS = 'sessions';
const STORE_FRAMES = 'frames';
const STORE_VIDEOS = 'videos';

export function createDefaultTimedBurstConfig(): TimedBurstConfig {
  return {
    intervalSec: 2,
    frameCount: 50,
    unlimited: false,
    playbackFps: 24,
    keepScreenAwake: true,
    captureSound: true,
    flashBehavior: 'off',
  };
}

export function clampTimedBurstInterval(value: unknown, fallback = 2): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(TIMED_BURST_MIN_INTERVAL_SEC, Math.min(TIMED_BURST_MAX_INTERVAL_SEC, Math.round(num)));
}

export function clampTimedBurstFrameCount(value: unknown, fallback = 50): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(TIMED_BURST_MIN_FRAMES, Math.min(TIMED_BURST_MAX_FRAMES, Math.round(num)));
}

export function sanitizeTimedBurstFps(value: unknown, fallback: TimedBurstFps = 24): TimedBurstFps {
  const num = Number(value);
  if (TIMED_BURST_FPS_PRESETS.includes(num as TimedBurstFps)) {
    return num as TimedBurstFps;
  }
  return fallback;
}

export function sanitizeTimedBurstConfig(raw: Partial<TimedBurstConfig> | null | undefined): TimedBurstConfig {
  const def = createDefaultTimedBurstConfig();
  if (!raw || typeof raw !== 'object') return def;
  const flashBehavior: TimedBurstFlashBehavior =
    raw.flashBehavior === 'on' || raw.flashBehavior === 'auto' || raw.flashBehavior === 'off'
      ? raw.flashBehavior
      : def.flashBehavior;
  return {
    intervalSec: clampTimedBurstInterval(raw.intervalSec, def.intervalSec),
    frameCount: clampTimedBurstFrameCount(raw.frameCount, def.frameCount),
    unlimited: Boolean(raw.unlimited),
    playbackFps: sanitizeTimedBurstFps(raw.playbackFps, def.playbackFps),
    keepScreenAwake: typeof raw.keepScreenAwake === 'boolean' ? raw.keepScreenAwake : def.keepScreenAwake,
    captureSound: typeof raw.captureSound === 'boolean' ? raw.captureSound : def.captureSound,
    flashBehavior,
  };
}

export function loadTimedBurstConfig(): TimedBurstConfig {
  try {
    if (typeof localStorage === 'undefined') return createDefaultTimedBurstConfig();
    const raw = localStorage.getItem(TIMED_BURST_CONFIG_STORAGE_KEY);
    if (!raw) return createDefaultTimedBurstConfig();
    return sanitizeTimedBurstConfig(JSON.parse(raw) as Partial<TimedBurstConfig>);
  } catch {
    return createDefaultTimedBurstConfig();
  }
}

export function saveTimedBurstConfig(config: TimedBurstConfig): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(TIMED_BURST_CONFIG_STORAGE_KEY, JSON.stringify(sanitizeTimedBurstConfig(config)));
  } catch {
    // ignore storage errors
  }
}

/**
 * Total capture span from Frame 1 (t=0) through Frame N (t=(N-1)*interval).
 * Returns null in Unlimited mode.
 */
export function estimateCaptureDurationSec(config: Pick<TimedBurstConfig, 'intervalSec' | 'frameCount' | 'unlimited'>): number | null {
  if (config.unlimited) return null;
  return Math.max(0, config.frameCount - 1) * config.intervalSec;
}

/**
 * Total output video playback duration = N / playbackFps.
 * Returns null in Unlimited mode.
 */
export function estimateVideoDurationSec(config: Pick<TimedBurstConfig, 'frameCount' | 'playbackFps' | 'unlimited'>): number | null {
  if (config.unlimited) return null;
  return config.frameCount / Math.max(1, config.playbackFps);
}

/**
 * Monotonic target timestamp for 1-based frame index inside a contiguous capture segment.
 * Frame 1 executes at segmentStartMs (offset 0).
 */
export function computeSegmentFrameTargetMs(
  segmentStartMs: number,
  framesCompletedInSegment: number,
  intervalMs: number
): number {
  return segmentStartMs + framesCompletedInSegment * intervalMs;
}

export function formatClockMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatHumanDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0s';
  if (seconds < 10) {
    return `${seconds.toFixed(1).replace(/\.0$/, '')}s`;
  }
  const rounded = Math.round(seconds);
  const h = Math.floor(rounded / 3600);
  const m = Math.floor((rounded % 3600) / 60);
  const s = rounded % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m ${s}s` : `${h}h ${s}s`;
  if (m > 0) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  return `${s}s`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildFrameStorageKey(sessionId: string, index: number): string {
  return `${sessionId}::${String(index).padStart(6, '0')}`;
}

export function buildFrameFilename(index: number): string {
  return `frame_${String(index).padStart(6, '0')}.jpg`;
}

export function formatTimedBurstFilename(date: Date, sequenceNumber: number, extension: 'mp4' | 'webm' = 'mp4'): string {
  const y = String(date.getFullYear());
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const seq = String(Math.max(1, sequenceNumber)).padStart(3, '0');
  return `Kamira_TimedBurst_${y}${m}${d}_${seq}.${extension}`;
}

function openTimedBurstDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FRAMES)) {
        const frameStore = db.createObjectStore(STORE_FRAMES, { keyPath: 'key' });
        frameStore.createIndex('bySession', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_VIDEOS)) {
        db.createObjectStore(STORE_VIDEOS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open Timed Burst storage.'));
  });
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openTimedBurstDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = executor(store);
        let result: T;
        req.onsuccess = () => {
          result = req.result;
        };
        tx.oncomplete = () => {
          db.close();
          resolve(result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error || req.error || new Error('Storage transaction failed.'));
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error || new Error('Storage transaction aborted.'));
        };
      })
  );
}

export async function saveSessionRecord(session: TimedBurstSession): Promise<void> {
  await runTx(STORE_SESSIONS, 'readwrite', (store) => store.put(session));
}

export async function getSessionRecord(sessionId: string): Promise<TimedBurstSession | null> {
  const res = await runTx<TimedBurstSession | undefined>(STORE_SESSIONS, 'readonly', (store) => store.get(sessionId));
  return res || null;
}

export async function listRecoverableSessions(): Promise<TimedBurstSession[]> {
  try {
    const all = await runTx<TimedBurstSession[]>(STORE_SESSIONS, 'readonly', (store) => store.getAll());
    return (all || [])
      .filter((s) => s && s.status !== 'completed' && s.status !== 'idle')
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function saveBurstFrame(record: TimedBurstFrameRecord): Promise<void> {
  await runTx(STORE_FRAMES, 'readwrite', (store) => store.put(record));
}

export async function getBurstFrame(sessionId: string, index: number): Promise<TimedBurstFrameRecord | null> {
  const key = buildFrameStorageKey(sessionId, index);
  const res = await runTx<TimedBurstFrameRecord | undefined>(STORE_FRAMES, 'readonly', (store) => store.get(key));
  return res || null;
}

export async function listSessionFrames(sessionId: string): Promise<TimedBurstFrameRecord[]> {
  const db = await openTimedBurstDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FRAMES, 'readonly');
    const store = tx.objectStore(STORE_FRAMES);
    const idx = store.index('bySession');
    const req = idx.getAll(IDBKeyRange.only(sessionId));
    req.onsuccess = () => {
      const list = ((req.result as TimedBurstFrameRecord[]) || []).sort((a, b) => a.index - b.index);
      resolve(list);
    };
    tx.oncomplete = () => db.close();
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to read session frames.'));
    };
  });
}

export async function countSessionFrames(sessionId: string): Promise<number> {
  const db = await openTimedBurstDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FRAMES, 'readonly');
    const idx = tx.objectStore(STORE_FRAMES).index('bySession');
    const req = idx.count(IDBKeyRange.only(sessionId));
    req.onsuccess = () => resolve(req.result || 0);
    tx.oncomplete = () => db.close();
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to count session frames.'));
    };
  });
}

export async function deleteSessionFramesAndSession(sessionId: string): Promise<void> {
  const db = await openTimedBurstDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_FRAMES, STORE_SESSIONS], 'readwrite');
    const frameStore = tx.objectStore(STORE_FRAMES);
    const idx = frameStore.index('bySession');
    const keyCursorReq = idx.openKeyCursor(IDBKeyRange.only(sessionId));
    keyCursorReq.onsuccess = () => {
      const cursor = keyCursorReq.result;
      if (cursor) {
        frameStore.delete(cursor.primaryKey);
        cursor.continue();
      }
    };
    tx.objectStore(STORE_SESSIONS).delete(sessionId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to clean temporary session storage.'));
    };
  });
}

export async function savePersistedTimedBurstVideo(video: PersistedTimedBurstVideo): Promise<void> {
  await runTx(STORE_VIDEOS, 'readwrite', (store) => store.put(video));
}

export async function listPersistedTimedBurstVideos(): Promise<PersistedTimedBurstVideo[]> {
  try {
    const all = await runTx<PersistedTimedBurstVideo[]>(STORE_VIDEOS, 'readonly', (store) => store.getAll());
    return (all || []).sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function deletePersistedTimedBurstVideo(id: string): Promise<void> {
  await runTx(STORE_VIDEOS, 'readwrite', (store) => store.delete(id));
}

export async function getNextTimedBurstSequenceNumber(date: Date): Promise<number> {
  const y = String(date.getFullYear());
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const prefix = `Kamira_TimedBurst_${y}${m}${d}_`;
  try {
    const existing = await listPersistedTimedBurstVideos();
    let maxSeq = 0;
    for (const v of existing) {
      if (v.filename.startsWith(prefix)) {
        const rest = v.filename.slice(prefix.length).split('.')[0];
        const parsed = parseInt(rest, 10);
        if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
      }
    }
    return maxSeq + 1;
  } catch {
    return 1;
  }
}

export async function checkStorageHeadroom(minRequiredBytes = 12 * 1024 * 1024): Promise<{
  ok: boolean;
  availableBytes: number | null;
}> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number' && typeof est.usage === 'number') {
        const availableBytes = Math.max(0, est.quota - est.usage);
        return { ok: availableBytes >= minRequiredBytes, availableBytes };
      }
    }
  } catch {
    // ignore unsupported estimate
  }
  return { ok: true, availableBytes: null };
}
