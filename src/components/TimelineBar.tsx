import { useRef, useState } from 'react'
import { Scissors, Trash2 } from 'lucide-react'
import {
  type BuiltTimeline,
  type PreviewMode,
  sourceToTimelineSec,
  timelineToSourceSec,
} from '~/lib/cuts'
import type { CutSegment } from '~/lib/schema'
import { cn, formatDuration } from '~/lib/utils'

interface TimelineBarProps {
  sourceDurationSec: number
  cuts: CutSegment[]
  timeline: BuiltTimeline
  previewMode: PreviewMode
  currentTimeSec: number
  unifiedTimeSec?: number
  onSeekTimelineSec: (timelineSec: number) => void
  onSeekUnifiedSec?: (unifiedFullSec: number) => void
  onToggleCut: (cutId: string) => void
  onDeleteManualCut?: (cutId: string) => void
}

function getCutColorClasses(cut: CutSegment, isActive: boolean) {
  if (!isActive) {
    return 'bg-zinc-800/40 border border-dashed border-zinc-600/50 opacity-45'
  }
  switch (cut.reason) {
    case 'silence':
      return 'bg-amber-400/55 border-x border-amber-300/60'
    case 'retake':
      return 'bg-rose-500/60 border-x border-rose-400/70'
    case 'manual':
    case 'transcript':
    default:
      return 'bg-zinc-400/55 border-x border-zinc-300/60'
  }
}

function getCutChipClasses(cut: CutSegment, isActive: boolean) {
  if (!isActive) {
    return 'border-zinc-800 bg-zinc-950/60 text-zinc-500 line-through opacity-60 hover:opacity-90'
  }
  switch (cut.reason) {
    case 'silence':
      return 'border-amber-400/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20'
    case 'retake':
      return 'border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
    case 'manual':
    case 'transcript':
    default:
      return 'border-zinc-600 bg-zinc-800/70 text-zinc-200 hover:bg-zinc-700/70'
  }
}

function getCutLabel(reason: CutSegment['reason']) {
  switch (reason) {
    case 'silence':
      return 'Silence'
    case 'retake':
      return 'Retake'
    case 'transcript':
      return 'Transcript'
    case 'manual':
    default:
      return 'Manual'
  }
}

export function TimelineBar({
  sourceDurationSec,
  cuts,
  timeline,
  previewMode,
  currentTimeSec,
  unifiedTimeSec,
  onSeekTimelineSec,
  onSeekUnifiedSec,
  onToggleCut,
  onDeleteManualCut,
}: TimelineBarProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [isDragging, setIsDragging] = useState(false)

  const safeSourceDuration = Math.max(0.01, sourceDurationSec)
  const sourceTimeSec =
    unifiedTimeSec !== undefined
      ? Math.max(0, Math.min(safeSourceDuration, unifiedTimeSec))
      : previewMode === 'edited'
        ? timelineToSourceSec(currentTimeSec, timeline.segments)
        : Math.max(0, Math.min(safeSourceDuration, currentTimeSec))

  const playheadPct = Math.max(
    0,
    Math.min(100, (sourceTimeSec / safeSourceDuration) * 100),
  )

  const activeCuts = cuts.filter((c) => c.status === 'active' && c.enabled)
  const savedSec = Math.max(0, sourceDurationSec - timeline.totalDurationSec)

  function seekFromClientX(clientX: number) {
    const el = trackRef.current
    if (!el || sourceDurationSec <= 0) return
    const rect = el.getBoundingClientRect()
    const ratio = Math.max(
      0,
      Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)),
    )
    const targetSourceSec = ratio * sourceDurationSec
    if (onSeekUnifiedSec) {
      onSeekUnifiedSec(targetSourceSec)
      return
    }
    const targetTimelineSec =
      previewMode === 'edited'
        ? sourceToTimelineSec(targetSourceSec, timeline.segments)
        : targetSourceSec
    onSeekTimelineSec(targetTimelineSec)
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4">
      {/* Header: Summary & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Scissors className="h-4 w-4 text-amber-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            Non-Destructive Timeline
          </h2>
          <span className="rounded-full bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
            {previewMode === 'edited' ? 'Edited' : 'Full'}:{' '}
            {formatDuration(timeline.totalDurationSec)}
            {savedSec > 0.05 && (
              <span className="ml-1 text-emerald-400">
                (-{savedSec.toFixed(1)}s)
              </span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/60" />
            Keep
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-400/70" />
            Silence
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-500/70" />
            Retake
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-zinc-400/70" />
            Manual
          </span>
        </div>
      </div>

      {/* Scrubbable Color-Coded Bar */}
      <div className="space-y-1.5">
        <div
          ref={trackRef}
          role="slider"
          aria-label="Video timeline scrubber"
          aria-valuemin={0}
          aria-valuemax={Math.round(sourceDurationSec)}
          aria-valuenow={Math.round(sourceTimeSec)}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            setIsDragging(true)
            seekFromClientX(e.clientX)
          }}
          onPointerMove={(e) => {
            if (!isDragging) return
            seekFromClientX(e.clientX)
          }}
          onPointerUp={(e) => {
            if (isDragging) {
              setIsDragging(false)
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId)
              }
            }
          }}
          onPointerCancel={() => setIsDragging(false)}
          className="relative h-10 w-full cursor-ew-resize select-none overflow-hidden rounded-lg border border-zinc-800 bg-emerald-500/25"
        >
          {/* Base kept-segment subtle grid */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-emerald-500/15 to-emerald-500/5" />

          {/* Cut regions overlaid proportionally on source duration */}
          {cuts.map((cut) => {
            const leftPct = Math.max(
              0,
              Math.min(100, (cut.start / safeSourceDuration) * 100),
            )
            const widthPct = Math.max(
              0.3,
              Math.min(
                100 - leftPct,
                ((cut.end - cut.start) / safeSourceDuration) * 100,
              ),
            )
            const isActive = cut.status === 'active' && cut.enabled
            return (
              <div
                key={cut.id}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  onToggleCut(cut.id)
                }}
                title={`${getCutLabel(cut.reason)}: ${cut.start.toFixed(2)}s – ${cut.end.toFixed(2)}s (${isActive ? 'active' : 'disabled'} · double-click to toggle)`}
                style={{
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                }}
                className={cn(
                  'absolute inset-y-0 transition-opacity',
                  getCutColorClasses(cut, isActive),
                )}
              />
            )
          })}

          {/* Playhead */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_8px_rgba(255,255,255,0.85)]"
          >
            <div className="absolute -top-0.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[1px] bg-white" />
          </div>
        </div>

        <div className="flex items-center justify-between font-mono text-[11px] text-zinc-500">
          <span>
            Source: {formatDuration(sourceTimeSec)} /{' '}
            {formatDuration(sourceDurationSec)}
          </span>
          <span>
            {activeCuts.length} active {activeCuts.length === 1 ? 'cut' : 'cuts'}
            {cuts.length > activeCuts.length
              ? ` (${cuts.length - activeCuts.length} disabled)`
              : ''}
          </span>
        </div>
      </div>

      {/* Toggleable Cut Chips */}
      {cuts.length > 0 && (
        <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto pt-1">
          {cuts.map((cut) => {
            const isActive = cut.status === 'active' && cut.enabled
            const dur = Math.max(0, cut.end - cut.start)
            return (
              <div
                key={cut.id}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition',
                  getCutChipClasses(cut, isActive),
                )}
              >
                <button
                  type="button"
                  onClick={() => onToggleCut(cut.id)}
                  title={`Click to ${isActive ? 'disable (keep)' : 'enable (cut)'} · ${cut.start.toFixed(2)}s–${cut.end.toFixed(2)}s`}
                  className="inline-flex items-center gap-1"
                >
                  <span className="font-medium">
                    {getCutLabel(cut.reason)}
                  </span>
                  <span className="font-mono opacity-80">
                    {formatDuration(cut.start)} ({dur.toFixed(1)}s)
                  </span>
                </button>
                {cut.reason === 'manual' && onDeleteManualCut && (
                  <button
                    type="button"
                    onClick={() => onDeleteManualCut(cut.id)}
                    className="ml-0.5 rounded p-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
                    title="Remove manual cut"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
