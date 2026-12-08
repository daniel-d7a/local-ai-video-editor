import { Film, Layers, Scissors, Trash2, Volume2, VolumeX } from 'lucide-react'
import type { MediaSource, VideoClip, VideoClipLayout } from '~/lib/schema'
import { cn } from '~/lib/utils'

export function createVideo2Clip(
  source: MediaSource,
  timelineStartSec = 0,
): VideoClip {
  const maxDur = source.durationSec > 0 ? source.durationSec : 5
  const duration = Math.min(5, maxDur)
  return {
    id: `v2-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    sourceId: source.id,
    track: 'video2',
    sourceStartSec: 0,
    sourceEndSec: Math.round(duration * 1000) / 1000,
    timelineStartSec: Math.max(0, Math.round(timelineStartSec * 1000) / 1000),
    layout: 'full-screen',
    muteAudio: true,
    zoomPreset: 'none',
  }
}

export interface Video2ControlsProps {
  clip: VideoClip | null
  source?: MediaSource | null
  onUpdateClip: (clipId: string, patch: Partial<VideoClip>) => void
  onDeleteClip?: (clipId: string) => void
}

const LAYOUT_OPTIONS: Array<{
  value: VideoClipLayout
  label: string
  description: string
}> = [
  {
    value: 'full-screen',
    label: 'Full Screen',
    description: 'Covers entire canvas',
  },
  {
    value: 'pip',
    label: 'PiP',
    description: 'Top-right rounded card',
  },
  {
    value: 'top-half-split',
    label: 'Top Half',
    description: 'Top 50% above speaker',
  },
]

const MIN_CLIP_DURATION_SEC = 0.1

function roundMs(sec: number): number {
  return Math.round(sec * 1000) / 1000
}

export function Video2Controls({
  clip,
  source,
  onUpdateClip,
  onDeleteClip,
}: Video2ControlsProps) {
  if (!clip || clip.track !== 'video2') {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
        <div className="mb-2 flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 text-sky-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Video 2 Layer
          </h3>
        </div>
        <p className="text-xs text-zinc-500">
          Select a Video 2 clip on the timeline (or add one from Media Bin) to
          configure layout, audio, and trim.
        </p>
      </div>
    )
  }

  const currentLayout: VideoClipLayout = clip.layout ?? 'full-screen'
  const maxSourceDuration =
    source && source.durationSec > 0 ? source.durationSec : undefined
  const clipDuration = Math.max(
    MIN_CLIP_DURATION_SEC,
    clip.sourceEndSec - clip.sourceStartSec,
  )

  function handleStartChange(rawValue: string) {
    if (!clip) return
    const parsed = Number(rawValue)
    if (!Number.isFinite(parsed)) return
    const clampedStart = roundMs(
      Math.max(
        0,
        Math.min(parsed, clip.sourceEndSec - MIN_CLIP_DURATION_SEC),
      ),
    )
    onUpdateClip(clip.id, { sourceStartSec: clampedStart })
  }

  function handleEndChange(rawValue: string) {
    if (!clip) return
    const parsed = Number(rawValue)
    if (!Number.isFinite(parsed)) return
    const upperBound =
      maxSourceDuration !== undefined ? maxSourceDuration : Infinity
    const clampedEnd = roundMs(
      Math.min(
        upperBound,
        Math.max(parsed, clip.sourceStartSec + MIN_CLIP_DURATION_SEC),
      ),
    )
    onUpdateClip(clip.id, { sourceEndSec: clampedEnd })
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <h3 className="truncate text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Video 2 · {source?.label ?? clip.sourceId}
          </h3>
        </div>
        {onDeleteClip && (
          <button
            type="button"
            onClick={() => onDeleteClip(clip.id)}
            title="Remove Video 2 clip"
            className="rounded p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="space-y-3">
        {/* Layout Selector */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1 text-[11px] font-medium text-zinc-400">
            <Film className="h-3 w-3 text-zinc-500" />
            Layout
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {LAYOUT_OPTIONS.map((opt) => {
              const isSelected = currentLayout === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  title={opt.description}
                  onClick={() => onUpdateClip(clip.id, { layout: opt.value })}
                  className={cn(
                    'rounded-lg border px-2 py-1.5 text-xs font-medium transition',
                    isSelected
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
                  )}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* Audio Toggle */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1 text-[11px] font-medium text-zinc-400">
            {clip.muteAudio ? (
              <VolumeX className="h-3 w-3 text-zinc-500" />
            ) : (
              <Volume2 className="h-3 w-3 text-zinc-500" />
            )}
            Clip Audio
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onUpdateClip(clip.id, { muteAudio: true })}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition',
                clip.muteAudio
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
              )}
            >
              <VolumeX className="h-3.5 w-3.5" />
              Mute
            </button>
            <button
              type="button"
              onClick={() => onUpdateClip(clip.id, { muteAudio: false })}
              className={cn(
                'inline-flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition',
                !clip.muteAudio
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
              )}
            >
              <Volume2 className="h-3.5 w-3.5" />
              Keep Audio
            </button>
          </div>
        </div>

        {/* Source Trim Inputs */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-zinc-400">
            <span className="flex items-center gap-1">
              <Scissors className="h-3 w-3 text-zinc-500" />
              Source Trim (sec)
            </span>
            <span className="font-mono text-[10px] text-zinc-500">
              Dur: {clipDuration.toFixed(2)}s
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="block text-[10px] text-zinc-500">Start (s)</span>
              <input
                type="number"
                step={0.1}
                min={0}
                max={Math.max(0, clip.sourceEndSec - MIN_CLIP_DURATION_SEC)}
                value={clip.sourceStartSec}
                onChange={(e) => handleStartChange(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-100 focus:border-sky-400/60 focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] text-zinc-500">End (s)</span>
              <input
                type="number"
                step={0.1}
                min={clip.sourceStartSec + MIN_CLIP_DURATION_SEC}
                max={maxSourceDuration}
                value={clip.sourceEndSec}
                onChange={(e) => handleEndChange(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-100 focus:border-sky-400/60 focus:outline-none"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  )
}
