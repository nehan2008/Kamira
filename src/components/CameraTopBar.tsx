import React from 'react';
import {
  Bug,
  Camera,
  Clock,
  Download,
  ImagePlus,
  RefreshCw,
  ScanFace,
  Unlock,
  Video,
  Zap,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

export type FlashMode = 'off' | 'auto' | 'on';

interface CameraTopBarProps {
  isLiveCam: boolean;
  facingMode: 'user' | 'environment';
  isRecording: boolean;
  recordingSeconds: number;
  showClock: boolean;
  flashMode: FlashMode;
  hdrEnabled: boolean;
  timerSec: number;
  autoFrameEnabled: boolean;
  subjectLocked: boolean;
  debugOverlay: boolean;
  onCycleFlash: () => void;
  onToggleAutoFrame: () => void;
  onUnlockSubject: () => void;
  onToggleDebug: () => void;
  onToggleHdr: () => void;
  onCycleTimer: () => void;
  onUploadClick: () => void;
  onToggleLiveCam: () => void;
  onFlipCamera: () => void;
  onSavePng: () => void;
}

export const CameraTopBar: React.FC<CameraTopBarProps> = ({
  isLiveCam,
  facingMode,
  isRecording,
  recordingSeconds,
  showClock,
  flashMode,
  hdrEnabled,
  timerSec,
  autoFrameEnabled,
  subjectLocked,
  debugOverlay,
  onCycleFlash,
  onToggleAutoFrame,
  onUnlockSubject,
  onToggleDebug,
  onToggleHdr,
  onCycleTimer,
  onUploadClick,
  onToggleLiveCam,
  onFlipCamera,
  onSavePng,
}) => {
  const fmtRecClock = (sec: number) => {
    const h = String(Math.floor(sec / 3600)).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  };

  return (
    <header className="shrink-0 bg-black px-2.5 sm:px-5 pt-[env(safe-area-inset-top)] min-h-[2.75rem] sm:min-h-[3rem] flex items-center justify-between gap-2 select-none">
      {/* Left: Classic Monochrome Camera Toggles (Flash · Auto Framing · HDR · Timer · Input) */}
      <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={onCycleFlash}
          className={`h-9 min-w-[36px] sm:min-w-[40px] px-1 sm:px-1.5 flex items-center justify-center gap-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            flashMode === 'on'
              ? 'text-[#facc15]'
              : flashMode === 'auto'
              ? 'text-white'
              : 'text-zinc-300 hover:text-white'
          }`}
          title={`Flash: ${flashMode.toUpperCase()}`}
          aria-label={`Flash ${flashMode}`}
        >
          <Zap className="w-4 h-4 stroke-[1.75]" />
          <span className="text-[10px] sm:text-[11px] uppercase tracking-wide">{flashMode}</span>
        </button>

        <button
          type="button"
          onClick={onToggleAutoFrame}
          className={`h-9 min-w-[32px] sm:min-w-[40px] px-1 sm:px-1.5 flex items-center justify-center gap-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            autoFrameEnabled ? 'text-[#facc15]' : 'text-zinc-400 hover:text-white'
          }`}
          title={`Auto-Frame: ${autoFrameEnabled ? 'ON' : 'OFF'} (a)`}
          aria-pressed={autoFrameEnabled}
        >
          <ScanFace className="w-4 h-4 stroke-[1.75]" />
          <span className="hidden sm:inline text-[10px] sm:text-[11px] uppercase tracking-wide">Auto</span>
        </button>

        {subjectLocked && (
          <button
            type="button"
            onClick={onUnlockSubject}
            className="h-7 px-2 rounded-full bg-[#facc15]/20 border border-[#facc15]/50 text-[#facc15] flex items-center justify-center gap-1 text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="Unlock Subject (c / right-click)"
          >
            <Unlock className="w-3 h-3 stroke-[2]" />
            <span>Unlock</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleHdr}
          className={`h-9 px-1 sm:px-1.5 flex items-center justify-center text-[11px] font-semibold tracking-wide transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            hdrEnabled ? 'text-[#facc15]' : 'text-zinc-300 hover:text-white'
          }`}
          title="Toggle HDR Tone"
          aria-pressed={hdrEnabled}
        >
          HDR
        </button>

        <button
          type="button"
          onClick={onCycleTimer}
          className={`h-9 min-w-[30px] sm:min-w-[36px] px-1 flex items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            timerSec > 0 ? 'text-[#facc15]' : 'text-zinc-300 hover:text-white'
          }`}
          title={timerSec > 0 ? `Self-Timer: ${timerSec}s` : 'Self-Timer: Off'}
          aria-label="Cycle Self-Timer"
        >
          <Clock className="w-4 h-4 stroke-[1.75]" />
          {timerSec > 0 && <span className="tabular-nums">{timerSec}s</span>}
        </button>

        <button
          type="button"
          onClick={onToggleLiveCam}
          className={`h-9 min-w-[30px] sm:min-w-[36px] px-1 sm:px-1.5 flex items-center justify-center gap-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            isLiveCam ? 'text-[#facc15]' : 'text-zinc-300 hover:text-white'
          }`}
          title={isLiveCam ? 'Stop Live Camera' : 'Start Live Camera'}
          aria-label={isLiveCam ? 'Stop Live Camera' : 'Start Live Camera'}
        >
          {isLiveCam ? <Video className="w-4 h-4 stroke-[1.75]" /> : <Camera className="w-4 h-4 stroke-[1.75]" />}
          <span className="hidden md:inline">{isLiveCam ? 'Live' : 'Cam'}</span>
        </button>

        <button
          type="button"
          onClick={onUploadClick}
          className="h-9 min-w-[30px] sm:min-w-[36px] px-1 sm:px-1.5 flex items-center justify-center gap-1 text-[11px] font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          title="Load Photo"
          aria-label="Load Photo"
        >
          <ImagePlus className="w-4 h-4 stroke-[1.75]" />
          <span className="hidden md:inline">Import</span>
        </button>
      </div>

      {/* Center: Classic iPhone 6 Recording Clock */}
      <div className="flex items-center justify-center min-w-0">
        {showClock && (
          <div className="flex items-center gap-1.5">
            {isRecording && <span className="w-2 h-2 rounded-full bg-[#ef4444]" aria-hidden="true" />}
            <span
              className={`text-sm sm:text-base font-medium tracking-[0.06em] tabular-nums whitespace-nowrap ${
                isRecording ? 'text-[#ef4444]' : 'text-white'
              }`}
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {fmtRecClock(recordingSeconds)}
            </span>
          </div>
        )}
      </div>

      {/* Right: Debug Overlay, Camera Switch & Export */}
      <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleDebug}
          className={`h-9 min-w-[34px] px-1.5 flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            debugOverlay ? 'text-[#22d3ee]' : 'text-zinc-300 hover:text-white'
          }`}
          title={`Tracking Debug Overlay: ${debugOverlay ? 'ON' : 'OFF'} (h)`}
          aria-pressed={debugOverlay}
        >
          <Bug className="w-4 h-4 stroke-[1.75]" />
          <span className="hidden lg:inline text-[11px]">Debug</span>
        </button>

        <button
          type="button"
          onClick={onFlipCamera}
          className="h-9 min-w-[38px] px-1.5 flex items-center justify-center gap-1 text-zinc-200 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          title={`Switch Camera (${facingMode === 'user' ? 'Front' : 'Rear'})`}
          aria-label="Switch Camera"
        >
          <RefreshCw className="w-[18px] h-[18px] stroke-[1.75]" />
          <span className="hidden lg:inline text-[11px]">{facingMode === 'user' ? 'Front' : 'Rear'}</span>
        </button>

        <button
          type="button"
          onClick={onSavePng}
          className="h-9 min-w-[38px] px-1.5 flex items-center justify-center gap-1 text-zinc-200 hover:text-[#facc15] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          title="Save Clean Frame PNG"
          aria-label="Save Frame"
        >
          <Download className="w-[18px] h-[18px] stroke-[1.75]" />
          <span className="hidden lg:inline text-[11px]">Save</span>
        </button>

        <PWAInstallButton />
      </div>
    </header>
  );
};
