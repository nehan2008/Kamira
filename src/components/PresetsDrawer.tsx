import React, { useMemo, useRef, useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import {
  CameraPresetCategory,
  CameraPresetDefinition,
} from '../types/camera';
import { SwipeBottomSheet } from './SwipeBottomSheet';

interface PresetsDrawerProps {
  open: boolean;
  presets: CameraPresetDefinition[];
  activePresetId: string | null;
  onClose: () => void;
  onSelectPreset: (preset: CameraPresetDefinition) => void;
  onCreatePreset: (name: string, category: Exclude<CameraPresetCategory, 'all'>) => void;
  onDeletePreset: (id: string) => void;
  onResetPreset: () => void;
}

const PRESET_TABS: { id: CameraPresetCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'night', label: 'Night' },
  { id: 'film', label: 'Film' },
  { id: 'portrait', label: 'Portrait' },
  { id: 'retro', label: 'Retro' },
];

const SAVE_CATEGORIES: { id: Exclude<CameraPresetCategory, 'all'>; label: string }[] = [
  { id: 'film', label: 'Film' },
  { id: 'night', label: 'Night' },
  { id: 'portrait', label: 'Portrait' },
  { id: 'retro', label: 'Retro' },
];

export const PresetsDrawer: React.FC<PresetsDrawerProps> = ({
  open,
  presets,
  activePresetId,
  onClose,
  onSelectPreset,
  onCreatePreset,
  onDeletePreset,
  onResetPreset,
}) => {
  const [category, setCategory] = useState<CameraPresetCategory>('all');
  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftCategory, setDraftCategory] = useState<Exclude<CameraPresetCategory, 'all'>>('film');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const visiblePresets = useMemo(
    () =>
      category === 'all'
        ? presets
        : presets.filter((preset) => preset.category === category),
    [presets, category]
  );

  const openCreator = () => {
    setCreating(true);
    setDraftName('');
    setDraftCategory(category === 'all' ? 'film' : category);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) return;
    onCreatePreset(trimmed, draftCategory);
    setCreating(false);
    setDraftName('');
  };

  return (
    <SwipeBottomSheet open={open} ariaLabel="Camera Presets" onClose={onClose}>
      {(scrollRef) => (
        <>
          {/* Header with + button to create custom preset */}
          <div
            data-sheet-drag
            className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 shrink-0 cursor-grab active:cursor-grabbing"
          >
            <span className="text-xs font-semibold tracking-[0.14em] uppercase text-white">Presets</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={openCreator}
                className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                  creating
                    ? 'bg-[#facc15] text-black'
                    : 'bg-white/8 text-[#facc15] hover:bg-white/14'
                }`}
                title="Save current camera settings as preset"
                aria-label="Create new preset"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onResetPreset}
                className="px-2 py-1 text-[11px] font-medium text-zinc-400 hover:text-white transition-colors cursor-pointer"
              >
                Default
              </button>
            </div>
          </div>

          {/* Inline Create Custom Preset Bar */}
          {creating && (
            <form
              onSubmit={handleSave}
              data-no-sheet-drag
              className="px-3.5 py-2.5 border-b border-white/10 bg-white/[0.03] flex flex-col gap-2 shrink-0"
            >
              <div className="flex items-center gap-1.5">
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={32}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="Name your preset..."
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-md bg-black/60 border border-white/15 focus:border-[#facc15]/70 text-xs text-white placeholder:text-zinc-500 outline-none"
                />
                <button
                  type="submit"
                  disabled={!draftName.trim()}
                  className="h-8 px-3 rounded-md bg-[#facc15] disabled:bg-white/10 disabled:text-zinc-500 text-black text-[11px] font-semibold cursor-pointer shrink-0 transition-colors"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="w-8 h-8 rounded-md bg-white/6 hover:bg-white/12 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                  aria-label="Cancel creating preset"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-zinc-500 uppercase tracking-wider mr-0.5">Group</span>
                {SAVE_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setDraftCategory(cat.id)}
                    className={`h-6 px-2 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                      draftCategory === cat.id
                        ? 'bg-[#facc15]/18 text-[#facc15]'
                        : 'bg-white/5 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </form>
          )}

          {/* Minimal Underlined Category Strip */}
          <div className="grid grid-cols-5 border-b border-white/10 shrink-0 px-2">
            {PRESET_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setCategory(t.id)}
                className={`h-9 text-[11px] font-medium transition-colors cursor-pointer relative whitespace-nowrap ${
                  category === t.id ? 'text-[#facc15]' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t.label}
                {category === t.id && <span className="absolute inset-x-2 bottom-0 h-[1.5px] bg-[#facc15]" />}
              </button>
            ))}
          </div>

          {/* Scrollable Preset List */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto darkroom-scroll p-3.5 flex flex-col gap-1.5">
            {visiblePresets.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <div
                  key={preset.id}
                  onClick={() => onSelectPreset(preset)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectPreset(preset);
                    }
                  }}
                  className={`w-full px-3 py-2.5 rounded-lg text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#facc15]/14 text-white'
                      : 'bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200'
                  }`}
                >
                  <div className="min-w-0 flex flex-col gap-0.5 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-xs font-semibold truncate ${
                          active ? 'text-[#facc15]' : 'text-white'
                        }`}
                      >
                        {preset.name}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-500 truncate">
                        {preset.specs.join(' · ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 truncate">{preset.tagline}</p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {preset.isCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeletePreset(preset.id);
                        }}
                        className="w-6 h-6 rounded flex items-center justify-center text-zinc-500 hover:text-red-400 hover:bg-white/8 transition-colors cursor-pointer"
                        title="Delete custom preset"
                        aria-label={`Delete ${preset.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded flex items-center gap-1 ${
                        active ? 'bg-[#facc15]/20 text-[#facc15]' : 'bg-black/45 text-zinc-400'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" />}
                      <span>{preset.badge}</span>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </SwipeBottomSheet>
  );
};
