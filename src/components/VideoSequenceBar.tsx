import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Film,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react'
import type { MediaSource, RawAnalysis, VideoClip } from '~/lib/schema'
import { cn, formatDuration } from '~/lib/utils'

interface VideoSequenceBarProps {
  clips: VideoClip[]
  sources: MediaSource[]
  rawAnalyses: Record<string, RawAnalysis>
  isAnalyzing: boolean
  analyzingSourceId?: string | null
  onMoveClip: (clipId: string, direction: 'left' | 'right') => void
  onTrimClip: (
    clipId: string,
    sourceStartSec: number,
    sourceEndSec: number,
  ) => void
  onRemoveClip: (clipId: string) => void
  onAnalyzeSource: (sourceId: string) => void
  onAnalyzeAll: () => void
}

export function VideoSequenceBar({
  clips,
  sources,
  rawAnalyses,
  isAnalyzing,
  analyzingSourceId,
  onMoveClip,
  onTrimClip,
  onRemoveClip,
  onAnalyzeSource,
  onAnalyzeAll,
}: VideoSequenceBarProps) {
  const totalFullSec = clips.reduce(
    (sum, c) => sum + Math.max(0, c.sourceEndSec - c.sourceStartSec),
    0,
  )
  const unanalyzedCount = new Set(
    clips.map((c) => c.sourceId).filter((sid) => !rawAnalyses[sid]),
  ).size

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Film className="h-4 w-4 text-amber-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            Video 1 Sequence
          </h2>
          <span className="rounded-full bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
            {clips.length} {clips.length === 1 ? 'clip' : 'clips'} ·{' '}
            {formatDuration(totalFullSec)}
          </span>
        </div>

        <button
          type="button"
          disabled={isAnalyzing || clips.length === 0}
          onClick={onAnalyzeAll}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs font-medium text-amber-300 transition hover:bg-amber-400/20 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isAnalyzing && !analyzingSourceId ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Analyzing All...
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              {unanalyzedCount > 0
                ? `Analyze All Clips (${unanalyzedCount} new)`
                : 'Analyze All Clips'}
            </>
          )}
        </button>
      </div>

      <div className="flex gap-2.5 overflow-x-auto pb-1">
        {clips.map((clip, index) => {
          const source = sources.find((s) => s.id === clip.sourceId)
          const maxDuration =
            source && source.durationSec > 0
              ? source.durationSec
              : Math.max(clip.sourceEndSec, 0)
          const clipDur = Math.max(0, clip.sourceEndSec - clip.sourceStartSec)
          const isAnalyzed = Boolean(rawAnalyses[clip.sourceId])
          const isAnalyzingThis =
            isAnalyzing && analyzingSourceId === clip.sourceId

          return (
            <div
              key={clip.id}
              className="flex min-w-[240px] max-w-[270px] shrink-0 flex-col gap-2 rounded-lg border border-zinc-800 bg-zinc-950/80 p-3"
            >
              {/* Top Row: Index, Source Label, Reorder & Delete */}
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                    #{index + 1}
                  </span>
                  <span
                    className="truncate text-xs font-medium text-zinc-200"
                    title={source?.label ?? clip.sourceId}
                  >
                    {source?.label ?? clip.sourceId}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    title="Move Left"
                    disabled={index === 0}
                    onClick={() => onMoveClip(clip.id, 'left')}
                    className="rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Move Right"
                    disabled={index === clips.length - 1}
                    onClick={() => onMoveClip(clip.id, 'right')}
                    className="rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  {clips.length > 1 && (
                    <button
                      type="button"
                      title="Remove clip from Video 1"
                      onClick={() => onRemoveClip(clip.id)}
                      className="rounded p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Trim Start / End */}
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <label className="flex flex-col gap-0.5 text-zinc-400">
                  <span className="text-[10px]">Start (s)</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, clip.sourceEndSec - 0.1)}
                    step={0.1}
                    value={Number(clip.sourceStartSec.toFixed(2))}
                    onChange={(e) => {
                      const val = Number.parseFloat(e.target.value)
                      if (!Number.isFinite(val)) return
                      const clamped = Math.max(
                        0,
                        Math.min(clip.sourceEndSec - 0.1, val),
                      )
                      onTrimClip(clip.id, clamped, clip.sourceEndSec)
                    }}
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-200 focus:border-amber-400/60 focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-0.5 text-zinc-400">
                  <span className="text-[10px]">End (s)</span>
                  <input
                    type="number"
                    min={clip.sourceStartSec + 0.1}
                    max={maxDuration > 0 ? maxDuration : undefined}
                    step={0.1}
                    value={Number(clip.sourceEndSec.toFixed(2))}
                    onChange={(e) => {
                      const val = Number.parseFloat(e.target.value)
                      if (!Number.isFinite(val)) return
                      const upper =
                        maxDuration > 0 ? maxDuration : Number.POSITIVE_INFINITY
                      const clamped = Math.min(
                        upper,
                        Math.max(clip.sourceStartSec + 0.1, val),
                      )
                      onTrimClip(clip.id, clip.sourceStartSec, clamped)
                    }}
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-200 focus:border-amber-400/60 focus:outline-none"
                  />
                </label>
              </div>

              {/* Footer: Clip duration + Analysis status */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="font-mono text-[10px] text-zinc-500">
                  Dur: {clipDur.toFixed(1)}s
                </span>

                <div className="flex items-center gap-1.5">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium',
                      isAnalyzed
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-zinc-800 text-zinc-400',
                    )}
                  >
                    {isAnalyzed && <CheckCircle2 className="h-2.5 w-2.5" />}
                    {isAnalyzed ? 'Analyzed' : 'Not analyzed'}
                  </span>

                  <button
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => onAnalyzeSource(clip.sourceId)}
                    title={
                      isAnalyzed
                        ? 'Re-analyze this source'
                        : 'Analyze this source'
                    }
                    className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300 transition hover:border-amber-400/50 hover:text-amber-300 disabled:opacity-50"
                  >
                    {isAnalyzingThis ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : isAnalyzed ? (
                      'Re-run'
                    ) : (
                      'Analyze'
                    )}
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
