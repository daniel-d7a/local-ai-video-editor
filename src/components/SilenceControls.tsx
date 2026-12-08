import { RotateCcw, VolumeX } from 'lucide-react'
import type { CutSegment, SilenceSettings } from '~/lib/schema'

interface SilenceControlsProps {
  settings: SilenceSettings
  cuts: CutSegment[]
  hasSpeechIntervals: boolean
  onChange: (nextSettings: SilenceSettings) => void
}

const DEFAULT_SILENCE_SETTINGS: SilenceSettings = {
  minSilenceSec: 0.4,
  padBeforeSec: 0.08,
  padAfterSec: 0.08,
}

export function SilenceControls({
  settings,
  cuts,
  hasSpeechIntervals,
  onChange,
}: SilenceControlsProps) {
  const silenceCuts = cuts.filter((c) => c.reason === 'silence')
  const activeSilenceCuts = silenceCuts.filter(
    (c) => c.status === 'active' && c.enabled,
  )
  const savedSec = activeSilenceCuts.reduce(
    (acc, c) => acc + Math.max(0, c.end - c.start),
    0,
  )

  function updateField(field: keyof SilenceSettings, value: number) {
    const rounded = Math.round(value * 100) / 100
    onChange({
      ...settings,
      [field]: rounded,
    })
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <VolumeX className="h-3.5 w-3.5 text-amber-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Silence Removal
          </h3>
        </div>
        <button
          type="button"
          onClick={() => onChange(DEFAULT_SILENCE_SETTINGS)}
          className="inline-flex items-center gap-1 text-[11px] text-zinc-400 transition hover:text-zinc-200"
          title="Reset silence settings to defaults"
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
      </div>

      {!hasSpeechIntervals ? (
        <p className="rounded-lg border border-zinc-800/80 bg-zinc-900/50 px-3 py-2 text-[11px] text-zinc-400">
          Run <span className="font-medium text-amber-300">Analyze Speech</span>{' '}
          to detect Silero VAD speech intervals. Sliders update cuts instantly
          without re-running Python.
        </p>
      ) : (
        <div className="mb-3 flex items-center justify-between rounded-lg border border-amber-400/20 bg-amber-400/5 px-2.5 py-1.5 text-[11px]">
          <span className="text-zinc-300">
            {activeSilenceCuts.length} active silence{' '}
            {activeSilenceCuts.length === 1 ? 'cut' : 'cuts'}
          </span>
          <span className="font-mono font-medium text-amber-300">
            -{savedSec.toFixed(1)}s
          </span>
        </div>
      )}

      <div className="space-y-3.5">
        {/* Min Silence Duration */}
        <div>
          <div className="mb-1 flex items-center justify-between text-xs">
            <label
              htmlFor="min-silence-sec"
              className="font-medium text-zinc-300"
            >
              Min Silence
            </label>
            <span className="font-mono text-amber-300">
              {settings.minSilenceSec.toFixed(2)}s
            </span>
          </div>
          <input
            id="min-silence-sec"
            type="range"
            min={0.1}
            max={2.0}
            step={0.05}
            value={settings.minSilenceSec}
            onChange={(e) =>
              updateField('minSilenceSec', Number.parseFloat(e.target.value))
            }
            className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-zinc-800 accent-amber-400"
          />
          <div className="mt-1 flex justify-between text-[10px] text-zinc-500">
            <span>0.1s</span>
            <span>2.0s</span>
          </div>
        </div>

        {/* Pad Before Speech */}
        <div>
          <div className="mb-1 flex items-center justify-between text-xs">
            <label
              htmlFor="pad-before-sec"
              className="font-medium text-zinc-300"
            >
              Pad Before Speech
            </label>
            <span className="font-mono text-amber-300">
              {settings.padBeforeSec.toFixed(2)}s
            </span>
          </div>
          <input
            id="pad-before-sec"
            type="range"
            min={0}
            max={0.4}
            step={0.01}
            value={settings.padBeforeSec}
            onChange={(e) =>
              updateField('padBeforeSec', Number.parseFloat(e.target.value))
            }
            className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-zinc-800 accent-amber-400"
          />
          <div className="mt-1 flex justify-between text-[10px] text-zinc-500">
            <span>0.00s</span>
            <span>0.40s</span>
          </div>
        </div>

        {/* Pad After Speech */}
        <div>
          <div className="mb-1 flex items-center justify-between text-xs">
            <label
              htmlFor="pad-after-sec"
              className="font-medium text-zinc-300"
            >
              Pad After Speech
            </label>
            <span className="font-mono text-amber-300">
              {settings.padAfterSec.toFixed(2)}s
            </span>
          </div>
          <input
            id="pad-after-sec"
            type="range"
            min={0}
            max={0.4}
            step={0.01}
            value={settings.padAfterSec}
            onChange={(e) =>
              updateField('padAfterSec', Number.parseFloat(e.target.value))
            }
            className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-zinc-800 accent-amber-400"
          />
          <div className="mt-1 flex justify-between text-[10px] text-zinc-500">
            <span>0.00s</span>
            <span>0.40s</span>
          </div>
        </div>
      </div>
    </div>
  )
}
