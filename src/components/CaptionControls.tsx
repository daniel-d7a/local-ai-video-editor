import { Captions, ShieldCheck } from 'lucide-react'
import type { CaptionSettings } from '~/lib/schema'
import { cn } from '~/lib/utils'

export interface CaptionControlsProps {
  captions: CaptionSettings
  onChange: (patch: Partial<CaptionSettings>) => void
}

const PRESET_OPTIONS: Array<{
  value: CaptionSettings['preset']
  label: string
  description: string
}> = [
  { value: 'bold-outline', label: 'Bold Outline', description: 'Heavy stroke' },
  { value: 'highlight-pill', label: 'Highlight Pill', description: 'Active badge' },
  { value: 'minimal', label: 'Minimal', description: 'Soft shadow' },
]

const FONT_OPTIONS: Array<CaptionSettings['fontFamily']> = [
  'IBM Plex Sans Arabic',
  'Cairo',
]

export function CaptionControls({ captions, onChange }: CaptionControlsProps) {
  return (
    <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4">
      <div className="mb-4 flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
        <div className="flex items-center gap-2">
          <Captions className="h-4 w-4 text-amber-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            Reels Captions
          </h2>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={captions.enabled}
          onClick={() => onChange({ enabled: !captions.enabled })}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition',
            captions.enabled
              ? 'border-amber-400/70 bg-amber-400/15 text-amber-300'
              : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200',
          )}
        >
          <span
            className={cn(
              'h-2 w-2 rounded-full',
              captions.enabled ? 'bg-amber-400' : 'bg-zinc-600',
            )}
          />
          {captions.enabled ? 'Enabled' : 'Disabled'}
        </button>
      </div>

      <div
        className={cn(
          'space-y-4 transition-opacity',
          !captions.enabled && 'pointer-events-none opacity-50',
        )}
      >
        {/* Preset selector */}
        <div className="space-y-1.5">
          <label className="block text-[11px] font-medium text-zinc-400">
            Style Preset
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {PRESET_OPTIONS.map((option) => {
              const active = captions.preset === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => onChange({ preset: option.value })}
                  className={cn(
                    'flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition',
                    active
                      ? 'border-amber-400/70 bg-amber-400/10 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
                  )}
                >
                  <span className="text-xs font-medium">{option.label}</span>
                  <span className="text-[10px] text-zinc-500">
                    {option.description}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Font family */}
        <div className="space-y-1.5">
          <label className="block text-[11px] font-medium text-zinc-400">
            Arabic + Latin Font
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {FONT_OPTIONS.map((font) => {
              const active = captions.fontFamily === font
              return (
                <button
                  key={font}
                  type="button"
                  onClick={() => onChange({ fontFamily: font })}
                  className={cn(
                    'rounded-lg border px-3 py-1.5 text-xs font-medium transition',
                    active
                      ? 'border-amber-400/70 bg-amber-400/10 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
                  )}
                >
                  {font}
                </button>
              )
            })}
          </div>
        </div>

        {/* Words per chunk (2-5) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <label
              htmlFor="caption-words-per-chunk"
              className="font-medium text-zinc-400"
            >
              Words Per Chunk
            </label>
            <span className="font-mono text-zinc-200">
              {captions.wordsPerChunk} words
            </span>
          </div>
          <input
            id="caption-words-per-chunk"
            type="range"
            min={2}
            max={5}
            step={1}
            value={captions.wordsPerChunk}
            onChange={(e) =>
              onChange({ wordsPerChunk: Number(e.target.value) })
            }
            className="h-1.5 w-full cursor-pointer accent-amber-400"
          />
          <div className="flex justify-between font-mono text-[10px] text-zinc-500">
            <span>2</span>
            <span>3</span>
            <span>4</span>
            <span>5</span>
          </div>
        </div>

        {/* Font size & Vertical position */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <label
                htmlFor="caption-font-size"
                className="font-medium text-zinc-400"
              >
                Font Size
              </label>
              <span className="font-mono text-zinc-200">
                {captions.fontSize}px
              </span>
            </div>
            <input
              id="caption-font-size"
              type="range"
              min={28}
              max={96}
              step={2}
              value={captions.fontSize}
              onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-amber-400"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <label
                htmlFor="caption-position-y"
                className="font-medium text-zinc-400"
              >
                Vertical Pos
              </label>
              <span className="font-mono text-zinc-200">
                {Math.round(captions.positionY * 100)}%
              </span>
            </div>
            <input
              id="caption-position-y"
              type="range"
              min={0.15}
              max={0.9}
              step={0.01}
              value={captions.positionY}
              onChange={(e) =>
                onChange({ positionY: Number(e.target.value) })
              }
              className="h-1.5 w-full cursor-pointer accent-amber-400"
            />
          </div>
        </div>
      </div>

      {/* Preview-only Safe Zone toggle (kept active even if captions are off) */}
      <div className="mt-4 border-t border-zinc-800/80 pt-3">
        <button
          type="button"
          role="switch"
          aria-checked={captions.showSafeZone}
          onClick={() => onChange({ showSafeZone: !captions.showSafeZone })}
          className={cn(
            'flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition',
            captions.showSafeZone
              ? 'border-emerald-400/60 bg-emerald-400/10 text-emerald-200'
              : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
          )}
        >
          <span className="inline-flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" />
            9:16 Reels Safe Zone (Preview Only)
          </span>
          <span className="font-mono text-[11px]">
            {captions.showSafeZone ? 'ON' : 'OFF'}
          </span>
        </button>
      </div>
    </section>
  )
}
