import React, { useState } from 'react';
import { Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (!ok) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={`h-8 px-2 rounded-full border flex items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          isInstallable
            ? 'bg-[#facc15] border-[#facc15] text-black hover:bg-yellow-300'
            : 'bg-white/8 border-white/15 text-zinc-200 hover:text-[#facc15] hover:border-[#facc15]/40'
        }`}
        title={isInstallable ? 'Install Android App' : 'Install as Mobile App'}
        aria-label="Install App"
      >
        <Smartphone className="w-3.5 h-3.5 stroke-[2]" />
        <span className="hidden sm:inline">{isInstallable ? 'Install' : 'App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-3 sm:p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#141413] border border-white/15 p-5 shadow-2xl flex flex-col gap-3 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#facc15]/15 border border-[#facc15]/40 flex items-center justify-center text-[#facc15]">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">Install ASCII.CAM on {isIOS ? 'iPhone / iPad' : 'Android'}</h3>
                  <p className="text-[11px] text-zinc-400">Runs full-screen with offline darkroom &amp; camera access</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-xs text-zinc-300 space-y-2 list-decimal list-inside leading-relaxed bg-black/50 rounded-xl p-3 border border-white/8">
                <li>
                  Tap the <strong className="text-white">Share</strong> button in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#facc15]">Add to Home Screen</strong>.
                </li>
                <li>
                  Launch <strong className="text-white">ASCII.CAM</strong> from your home screen.
                </li>
              </ol>
            ) : (
              <div className="space-y-2.5">
                <ol className="text-xs text-zinc-300 space-y-2 list-decimal list-inside leading-relaxed bg-black/50 rounded-xl p-3 border border-white/8">
                  <li>
                    Open this app directly in <strong className="text-white">Chrome for Android</strong>, tap the <strong className="text-white">⋮ Menu</strong>, and choose <strong className="text-[#facc15]">Install app</strong> to run offline without Wi-Fi.
                  </li>
                  <li>
                    For a standalone <strong className="text-white">.apk</strong> file, open the included open-source <code className="text-[#facc15]">android/</code> Kotlin project in Android Studio (or run the GitHub Actions <code className="text-zinc-200">build-apk</code> workflow) after <code className="text-zinc-200">npm run build:android</code>.
                  </li>
                </ol>
                {isAndroid && !isInstallable && (
                  <p className="text-[11px] text-zinc-400 leading-snug">
                    Both options bundle the camera, 63 filters, Darkroom, and gallery locally on your phone with zero Wi-Fi required.
                  </p>
                )}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              {isInstallable && (
                <button
                  type="button"
                  onClick={() => void install()}
                  className="flex-1 h-9 rounded-lg bg-[#facc15] hover:bg-yellow-300 text-black text-xs font-semibold cursor-pointer"
                >
                  Install Now
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="flex-1 h-9 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-medium cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed top-12 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-1.5 rounded-full bg-amber-500/95 px-3 py-1 text-[11px] font-medium text-black shadow-lg pointer-events-none">
      <WifiOff className="w-3 h-3" />
      <span>Offline Mode — Local camera &amp; filters active</span>
    </div>
  );
};
