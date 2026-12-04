import React, { useEffect, useState } from 'react';
import { Download, Film, Pause, Play, X } from 'lucide-react';
import { CaptureItem } from '../types/camera';

interface GalleryModalProps {
  open: boolean;
  captures: CaptureItem[];
  onClose: () => void;
  onDownloadAsset: (url: string, filename: string) => void;
  onExportMotionStrip: (item: CaptureItem) => void;
}

export const GalleryModal: React.FC<GalleryModalProps> = ({
  open,
  captures,
  onClose,
  onDownloadAsset,
  onExportMotionStrip,
}) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(true);

  const item = captures[activeIdx] || null;

  useEffect(() => {
    if (!open || !item) return;
    setFrameIdx(Math.max(0, item.frames.length - 1));
    setPlaying(item.isMotion);
  }, [open, activeIdx, item?.id]);

  useEffect(() => {
    if (!open || !playing || !item || item.kind === 'video' || item.frames.length <= 1) return;
    const t = setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % item.frames.length);
    }, 115);
    return () => clearInterval(t);
  }, [open, playing, item]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-[#111110]/95 border border-white/10 p-4 flex flex-col gap-3 max-h-[90dvh]">
        <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-[#facc15]" />
            <span className="text-xs font-semibold tracking-[0.12em] uppercase text-white">
              Camera Roll ({captures.length})
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Close Gallery"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {item ? (
          <>
            <div className="w-full max-h-[50dvh] bg-black rounded-xl border border-white/8 flex items-center justify-center overflow-hidden">
              {item.kind === 'video' ? (
                <video
                  src={item.primaryUrl}
                  controls
                  autoPlay
                  loop
                  playsInline
                  className="max-w-full max-h-[50dvh]"
                />
              ) : (
                <img
                  src={item.frames[Math.min(frameIdx, item.frames.length - 1)]}
                  alt={`Captured frame ${item.filmCode}`}
                  className="max-w-full max-h-[50dvh] object-contain"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-zinc-400 font-mono">
              <span>
                {item.filmCode} · {item.timestamp} {item.kind === 'video' ? '· REEL' : item.isMotion ? `· MOTION (${item.frames.length}f)` : '· STILL'}
              </span>
              {item.caption && <span className="text-[#facc15] truncate max-w-full sm:max-w-[220px]">{item.caption}</span>}
            </div>

            {item.kind === 'photo' && item.frames.length > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="h-8 px-3 rounded-lg bg-white/8 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
                >
                  {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{playing ? 'Pause' : 'Play'}</span>
                </button>
                <input
                  type="range"
                  min={0}
                  max={item.frames.length - 1}
                  step={1}
                  value={Math.min(frameIdx, item.frames.length - 1)}
                  onChange={(e) => {
                    setPlaying(false);
                    setFrameIdx(Number(e.target.value));
                  }}
                  className="analog-slider flex-1"
                />
                <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                  {Math.min(frameIdx + 1, item.frames.length)}/{item.frames.length}
                </span>
              </div>
            )}

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() =>
                  onDownloadAsset(
                    item.kind === 'video'
                      ? item.primaryUrl
                      : item.frames[Math.min(frameIdx, item.frames.length - 1)],
                    item.kind === 'video'
                      ? `ascii-cam-reel-${item.id}.webm`
                      : `ascii-cam-${item.filmCode}-${item.id}.png`
                  )
                }
                className="h-9 px-3.5 rounded-lg bg-[#facc15] hover:bg-yellow-300 text-black text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{item.kind === 'video' ? 'Save Video Reel' : 'Save Still PNG'}</span>
              </button>

              {item.kind === 'photo' && item.frames.length > 1 && (
                <button
                  type="button"
                  onClick={() => onExportMotionStrip(item)}
                  className="h-9 px-3.5 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-white cursor-pointer"
                >
                  Save 6-Frame Strip
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
              {captures.map((cap, idx) => (
                <button
                  key={cap.id}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  className={`w-12 h-12 rounded-md overflow-hidden border shrink-0 cursor-pointer bg-black ${
                    idx === activeIdx ? 'border-[#facc15]' : 'border-white/15'
                  }`}
                >
                  {cap.kind === 'video' ? (
                    <div className="w-full h-full flex items-center justify-center text-[10px] font-mono font-semibold text-[#facc15]">
                      REEL
                    </div>
                  ) : (
                    <img src={cap.primaryUrl} alt={`Shot ${idx + 1}`} className="w-full h-full object-cover" />
                  )}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="py-12 text-center text-xs text-zinc-500">
            No photos or reels yet. Tap the shutter button to capture a frame.
          </div>
        )}
      </div>
    </div>
  );
};
