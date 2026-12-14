export type HapticFeedbackKind =
  | 'tap'
  | 'dial'
  | 'photo'
  | 'video-start'
  | 'video-stop'
  | 'burst'
  | 'error';

interface AndroidHapticBridge {
  triggerHaptic?: (kind: string) => void;
}

const WEB_VIBRATION_PATTERNS: Record<HapticFeedbackKind, number | number[]> = {
  tap: 10,
  dial: 8,
  photo: 16,
  'video-start': [16, 38, 22],
  'video-stop': 24,
  burst: 10,
  error: [12, 32, 12],
};

let lastRapidHapticAt = 0;
const RAPID_HAPTIC_COOLDOWN_MS = 32;

export function triggerHaptic(kind: HapticFeedbackKind): void {
  if (typeof window === 'undefined') return;

  if (kind === 'dial' || kind === 'tap') {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - lastRapidHapticAt < RAPID_HAPTIC_COOLDOWN_MS) {
      return;
    }
    lastRapidHapticAt = now;
  }

  try {
    const bridge = (window as unknown as { AndroidBridge?: AndroidHapticBridge }).AndroidBridge;
    if (bridge?.triggerHaptic) {
      bridge.triggerHaptic(kind);
      return;
    }
  } catch {
    // Fall back to standard Web Vibration API
  }

  try {
    const nav = navigator as Navigator & { vibrate?: (pattern: number | number[]) => boolean };
    if (typeof nav.vibrate === 'function') {
      nav.vibrate(WEB_VIBRATION_PATTERNS[kind]);
    }
  } catch {
    // Ignore unsupported or blocked vibration calls
  }
}
