import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Film,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Square,
  Trash2,
} from 'lucide-react';
import {
  formatClockMMSS,
  formatFileSize,
  formatHumanDuration,
  PersistedTimedBurstVideo,
  TimedBurstSession,
  TimedBurstStatus,
} from '../engine/timedBurstStorage';
import { TimedBurstEncodeProgress } from '../engine/timedBurstEncoder';

interface TimedBurstLiveHudProps {
  status: TimedBurstStatus;
  countdownSeconds: number | null;
  capturedCount: number;
  targetFrames: number | null; // null when unlimited
  nextFrameInSec: number;
  elapsedSec: number;
  onCancelCountdown: () => void;
  onPause: () => void;
  onResume: () => void;
  onRequestStop: () => void;
}

export const TimedBurstLiveHud: React.FC<TimedBurstLiveHudProps> = ({
  status,
  countdownSeconds,
  capturedCount,
  targetFrames,
  nextFrameInSec,
  elapsedSec,
  onCancelCountdown,
  onPause,
  onResume,
  onRequestStop,
}) => {
  if (status === 'idle' || status === 'completed' || status === 'generating' || status === 'error') {
    return null;
  }

  if (status === 'countdown' && countdownSeconds !== null) {
    return (
      <div className="absolute inset-0 z-40 bg-black/55 backdrop-blur-xs flex flex-col items-center justify-center gap-3 px-4">
        <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#facc15]">
          Timed Burst Starting
        </span>
        <div className="text-7xl font-mono font-semibold text-white tabular-nums">
          {countdownSeconds}
        </div>
        <button
          type="button"
          onClick={onCancelCountdown}
          className="h-11 px-5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-medium cursor-pointer"
        >
          Cancel
        </button>
      </div>
    );
  }

  const pct = targetFrames ? Math.min(100, Math.round((capturedCount / targetFrames) * 100)) : 0;
  const stateLabel =
    status === 'preparing'
      ? 'PREPARING'
      : status === 'saving'
      ? 'SAVING FRAME'
      : status === 'paused'
      ? 'PAUSED'
      : status === 'interrupted'
      ? 'INTERRUPTED'
      : 'CAPTURING';

  return (
    <>
      {/* Top Progress HUD */}
      <div
        role="status"
        aria-live="polite"
        className="absolute top-2.5 left-1/2 -translate-x-1/2 z-30 w-[min(92vw,360px)] rounded-2xl bg-black/85 backdrop-blur-md border border-white/12 px-3.5 py-2.5 flex flex-col gap-2"
      >
        <div className="flex items-center justify-between gap-2 text-xs font-mono">
          <span className="flex items-center gap-1.5 font-semibold text-[#facc15]">
            <span
              className={`w-2 h-2 rounded-full ${
                status === 'paused' ? 'bg-zinc-400' : 'bg-[#ef4444] animate-pulse'
              }`}
            />
            <span>{stateLabel}</span>
          </span>
          <span className="text-white font-semibold tabular-nums">
            {targetFrames ? `${capturedCount} / ${targetFrames} FRAMES` : `${capturedCount} FRAMES · ∞`}
          </span>
        </div>

        {targetFrames && (
          <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
            <div
              className="h-full bg-[#facc15] transition-all duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
        )}

        <div className="flex items-center justify-between text-[11px] font-mono text-zinc-300 tabular-nums">
          <span>
            {status === 'paused'
              ? 'NEXT FRAME PAUSED'
              : `NEXT FRAME IN ${formatClockMMSS(nextFrameInSec)}`}
          </span>
          <span className="text-zinc-400">ELAPSED {formatClockMMSS(elapsedSec)}</span>
        </div>
      </div>

      {/* Bottom Live Capture Controls (Pause/Resume + Stop) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5">
        {status === 'paused' ? (
          <button
            type="button"
            onClick={onResume}
            className="h-11 px-4 rounded-full bg-[#facc15] hover:bg-yellow-300 text-black text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-lg"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Resume</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onPause}
            className="h-11 px-4 rounded-full bg-black/85 hover:bg-zinc-900 border border-white/20 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer shadow-lg"
          >
            <Pause className="w-3.5 h-3.5" />
            <span>Pause</span>
          </button>
        )}

        <button
          type="button"
          onClick={onRequestStop}
          className="h-11 px-4 rounded-full bg-[#ef4444] hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-lg"
        >
          <Square className="w-3.5 h-3.5 fill-current" />
          <span>Stop</span>
        </button>
      </div>
    </>
  );
};

interface TimedBurstStopDialogProps {
  open: boolean;
  capturedCount: number;
  onGenerateVideo: () => void;
  onResume: () => void;
  onDiscard: () => void;
}

export const TimedBurstStopDialog: React.FC<TimedBurstStopDialogProps> = ({
  open,
  capturedCount,
  onGenerateVideo,
  onResume,
  onDiscard,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#111110] border border-white/12 p-5 flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-white">
            Stop Timed Burst?
          </h3>
          <p className="text-xs text-zinc-300">
            {capturedCount > 0
              ? `${capturedCount} frame${capturedCount === 1 ? '' : 's'} captured and stored safely. Choose how to proceed.`
              : 'No frames have been completed yet.'}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          {capturedCount > 0 && (
            <button
              type="button"
              onClick={onGenerateVideo}
              className="h-11 w-full rounded-xl bg-[#facc15] hover:bg-yellow-300 text-black text-xs font-semibold cursor-pointer"
            >
              Generate Video ({capturedCount} {capturedCount === 1 ? 'frame' : 'frames'})
            </button>
          )}
          <button
            type="button"
            onClick={onResume}
            className="h-11 w-full rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium cursor-pointer"
          >
            Resume Capture
          </button>
          <button
            type="button"
            onClick={onDiscard}
            className="h-11 w-full rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/10 hover:bg-[#ef4444]/20 text-[#fca5a5] text-xs font-medium cursor-pointer"
          >
            Discard Session
          </button>
        </div>
      </div>
    </div>
  );
};

interface TimedBurstRecoveryDialogProps {
  session: TimedBurstSession | null;
  onResumeCapture: () => void;
  onGenerateVideo: () => void;
  onDiscard: () => void;
}

export const TimedBurstRecoveryDialog: React.FC<TimedBurstRecoveryDialogProps> = ({
  session,
  onResumeCapture,
  onGenerateVideo,
  onDiscard,
}) => {
  if (!session) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#111110] border border-white/12 p-5 flex flex-col gap-4">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 text-[#facc15] shrink-0 mt-0.5" />
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-white">
              Unfinished Timed Burst Found
            </h3>
            <p className="text-xs text-zinc-300">
              {session.capturedCount} frame{session.capturedCount === 1 ? '' : 's'} saved from an interrupted{' '}
              {session.config.intervalSec}s session ({session.status}).
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {session.capturedCount > 0 && (
            <button
              type="button"
              onClick={onGenerateVideo}
              className="h-11 w-full rounded-xl bg-[#facc15] hover:bg-yellow-300 text-black text-xs font-semibold cursor-pointer"
            >
              Generate Video ({session.capturedCount} frames)
            </button>
          )}
          <button
            type="button"
            onClick={onResumeCapture}
            className="h-11 w-full rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium cursor-pointer"
          >
            Resume Capture
          </button>
          <button
            type="button"
            onClick={onDiscard}
            className="h-11 w-full rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/10 hover:bg-[#ef4444]/20 text-[#fca5a5] text-xs font-medium cursor-pointer"
          >
            Discard Unfinished Frames
          </button>
        </div>
      </div>
    </div>
  );
};

interface TimedBurstGeneratingModalProps {
  open: boolean;
  progress: TimedBurstEncodeProgress;
  errorMsg: string | null;
  onCancel: () => void;
  onRetry: () => void;
  onDiscard: () => void;
}

export const TimedBurstGeneratingModal: React.FC<TimedBurstGeneratingModalProps> = ({
  open,
  progress,
  errorMsg,
  onCancel,
  onRetry,
  onDiscard,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/88 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#111110] border border-white/12 p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[#facc15]">
            {errorMsg ? 'Video Generation Error' : 'Generating Your Video'}
          </span>
          {!errorMsg && (
            <span className="text-xs font-mono text-zinc-300 tabular-nums">{progress.percent}%</span>
          )}
        </div>

        {errorMsg ? (
          <>
            <p className="text-xs text-[#fca5a5] leading-relaxed">{errorMsg}</p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={onRetry}
                className="h-11 w-full rounded-xl bg-[#facc15] hover:bg-yellow-300 text-black text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry Video Generation</span>
              </button>
              <button
                type="button"
                onClick={onDiscard}
                className="h-11 w-full rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/10 hover:bg-[#ef4444]/20 text-[#fca5a5] text-xs font-medium cursor-pointer"
              >
                Discard Temporary Frames
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <div className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-[#facc15] transition-all duration-150"
                  style={{ width: `${Math.max(2, progress.percent)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono text-zinc-300 tabular-nums">
                <span>
                  {progress.processedFrames} / {progress.totalFrames} frames
                </span>
                <span>
                  {progress.estimatedRemainingSec !== null && progress.estimatedRemainingSec > 0
                    ? `~${formatHumanDuration(progress.estimatedRemainingSec)} left`
                    : progress.statusText}
                </span>
              </div>
            </div>

            <div className="text-[11px] text-zinc-400">{progress.statusText}</div>

            <button
              type="button"
              onClick={onCancel}
              className="h-11 w-full rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium cursor-pointer"
            >
              Cancel (Keep Frames)
            </button>
          </>
        )}
      </div>
    </div>
  );
};

interface TimedBurstCompleteModalProps {
  open: boolean;
  video: PersistedTimedBurstVideo | null;
  videoUrl: string | null;
  onOpenInGallery: () => void;
  onShare: (video: PersistedTimedBurstVideo) => void;
  onDelete: (video: PersistedTimedBurstVideo) => void;
  onStartNew: () => void;
}

export const TimedBurstCompleteModal: React.FC<TimedBurstCompleteModalProps> = ({
  open,
  video,
  videoUrl,
  onOpenInGallery,
  onShare,
  onDelete,
  onStartNew,
}) => {
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  if (!open || !video || !videoUrl) return null;

  const togglePlay = () => {
    const el = videoElRef.current;
    if (!el) return;
    if (el.paused) {
      if (el.ended) el.currentTime = 0;
      void el.play();
    } else {
      el.pause();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-2xl bg-[#111110] border border-white/12 p-4 sm:p-5 flex flex-col gap-3.5 my-auto">
        <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-[#facc15]" />
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-white">
              Timed Burst Complete
            </h2>
          </div>
          <span className="text-[10px] font-mono text-zinc-400 truncate max-w-[175px]">
            {video.filename}
          </span>
        </div>

        {/* Playable Preview */}
        <div className="w-full max-h-[38dvh] rounded-xl bg-black border border-white/10 overflow-hidden flex items-center justify-center">
          <video
            ref={videoElRef}
            src={videoUrl}
            controls
            playsInline
            loop
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onEnded={() => setIsPlaying(false)}
            className="max-w-full max-h-[38dvh]"
          />
        </div>

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-zinc-400">Frames</span>
            <span className="font-mono text-white tabular-nums">{video.totalFrames}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-zinc-400">Interval</span>
            <span className="font-mono text-white tabular-nums">{video.intervalSec}s</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-zinc-400">Playback</span>
            <span className="font-mono text-white tabular-nums">{video.playbackFps} FPS</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-zinc-400">Capture Time</span>
            <span className="font-mono text-white tabular-nums">
              {formatHumanDuration(video.actualCaptureDurationSec)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-zinc-400">Video Length</span>
            <span className="font-mono text-[#facc15] tabular-nums">
              {formatHumanDuration(video.videoDurationSec)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-zinc-400">Resolution</span>
            <span className="font-mono text-white tabular-nums">
              {video.width}×{video.height}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 col-span-2 pt-1 border-t border-white/8">
            <span className="text-zinc-400">File Size</span>
            <span className="font-mono text-white tabular-nums">{formatFileSize(video.sizeBytes)}</span>
          </div>
        </div>

        {/* 5 Completion Actions */}
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="h-11 rounded-xl bg-[#facc15] hover:bg-yellow-300 text-black text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{isPlaying ? 'Pause Video' : 'Play Video'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenInGallery}
              className="h-11 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Film className="w-3.5 h-3.5" />
              <span>Open in Gallery</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onShare(video)}
              className="h-11 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share Video</span>
            </button>

            <button
              type="button"
              onClick={() => onDelete(video)}
              className="h-11 rounded-xl border border-[#ef4444]/35 bg-[#ef4444]/10 hover:bg-[#ef4444]/20 text-[#fca5a5] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Video</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onStartNew}
            className="h-11 w-full rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-100 text-xs font-semibold uppercase tracking-[0.08em] cursor-pointer"
          >
            Start New Timed Burst
          </button>
        </div>
      </div>
    </div>
  );
};
