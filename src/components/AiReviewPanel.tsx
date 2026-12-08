import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  CheckCheck,
  Loader2,
  Redo2,
  RefreshCw,
  Scissors,
  Sparkles,
  SpellCheck,
  Undo2,
  X,
} from 'lucide-react'
import type { CutSegment, WordTimestamp } from '~/lib/schema'
import { cn, formatDuration } from '~/lib/utils'

interface OpencodeHealthState {
  status: 'checking' | 'connected' | 'offline'
  baseUrl?: string
  error?: string
}

interface AiReviewPanelProps {
  words: WordTimestamp[]
  cuts: CutSegment[]
  isReviewing: boolean
  reviewError: string | null
  canUndo: boolean
  canRedo: boolean
  onRunReview: () => Promise<void> | void
  onAcceptRetake: (cutId: string) => void
  onRejectRetake: (cutId: string) => void
  onAcceptAllRetakes: () => void
  onAcceptSpellingFix: (wordId: string) => void
  onRejectSpellingFix: (wordId: string) => void
  onAcceptAllSpellingFixes: () => void
  onRejectAllSpellingFixes: () => void
  onSeekToSec?: (sec: number) => void
  onUndo: () => void
  onRedo: () => void
}

export function AiReviewPanel({
  words,
  cuts,
  isReviewing,
  reviewError,
  canUndo,
  canRedo,
  onRunReview,
  onAcceptRetake,
  onRejectRetake,
  onAcceptAllRetakes,
  onAcceptSpellingFix,
  onRejectSpellingFix,
  onAcceptAllSpellingFixes,
  onRejectAllSpellingFixes,
  onSeekToSec,
  onUndo,
  onRedo,
}: AiReviewPanelProps) {
  const [health, setHealth] = useState<OpencodeHealthState>({
    status: 'checking',
  })

  const checkHealth = useCallback(async () => {
    setHealth((prev) => ({ ...prev, status: 'checking' }))
    try {
      const res = await fetch('/api/opencode/health')
      const data = (await res.json()) as {
        ok?: boolean
        baseUrl?: string
        error?: string
      }
      if (data.ok) {
        setHealth({ status: 'connected', baseUrl: data.baseUrl })
      } else {
        setHealth({
          status: 'offline',
          baseUrl: data.baseUrl,
          error: data.error || 'opencode serve is offline',
        })
      }
    } catch (err) {
      setHealth({
        status: 'offline',
        error:
          err instanceof Error ? err.message : 'Failed to check OpenCode health',
      })
    }
  }, [])

  useEffect(() => {
    void checkHealth()
  }, [checkHealth])

  const retakeCuts = cuts
    .filter((c) => c.reason === 'retake')
    .sort((a, b) => a.start - b.start)
  const pendingRetakes = retakeCuts.filter((c) => c.status === 'pending')
  const pendingSpellingWords = words.filter(
    (w) => w.aiFix?.status === 'pending',
  )

  const hasWords = words.some((w) => !w.deleted)
  const isConnected = health.status === 'connected'

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            AI Retake &amp; Spelling Review
          </h3>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo"
            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Undo2 className="h-3 w-3" />
            Undo
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo"
            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Redo2 className="h-3 w-3" />
            Redo
          </button>
        </div>
      </div>

      {/* OpenCode server connection bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/50 px-3 py-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
              health.status === 'connected' &&
                'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30',
              health.status === 'offline' &&
                'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30',
              health.status === 'checking' &&
                'bg-zinc-800 text-zinc-300',
            )}
          >
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                health.status === 'connected' && 'bg-emerald-400',
                health.status === 'offline' && 'bg-rose-400',
                health.status === 'checking' && 'animate-pulse bg-zinc-400',
              )}
            />
            {health.status === 'connected'
              ? 'Connected'
              : health.status === 'offline'
                ? 'Offline'
                : 'Checking...'}
          </span>

          {health.status === 'offline' && (
            <span className="text-[11px] text-zinc-400">
              Run{' '}
              <code className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[10px] text-amber-300">
                opencode serve
              </code>{' '}
              locally
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void checkHealth()}
            disabled={health.status === 'checking'}
            title="Refresh OpenCode connection status"
            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
          >
            <RefreshCw
              className={cn(
                'h-3 w-3',
                health.status === 'checking' && 'animate-spin',
              )}
            />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => void onRunReview()}
            disabled={!isConnected || !hasWords || isReviewing}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-400 px-2.5 py-1 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isReviewing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {isReviewing ? 'Reviewing...' : 'Run AI Review'}
          </button>
        </div>
      </div>

      {reviewError && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
          <span>{reviewError}</span>
        </div>
      )}

      {/* Retake cuts queue */}
      <div className="space-y-3">
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
              <Scissors className="h-3 w-3 text-rose-400" />
              <span>Retake Cuts</span>
              <span className="rounded-full bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                {pendingRetakes.length} pending / {retakeCuts.length} total
              </span>
            </div>

            {pendingRetakes.length > 0 && (
              <button
                type="button"
                onClick={onAcceptAllRetakes}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20"
              >
                <CheckCheck className="h-3 w-3" />
                Accept All
              </button>
            )}
          </div>

          {retakeCuts.length === 0 ? (
            <p className="rounded-lg border border-zinc-800/60 bg-zinc-900/30 px-3 py-2 text-[11px] text-zinc-500">
              {hasWords
                ? 'No retake cuts flagged yet. Run AI Review to detect false starts and stumbles.'
                : 'Analyze speech first to enable AI retake detection.'}
            </p>
          ) : (
            <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
              {retakeCuts.map((cut) => (
                <div
                  key={cut.id}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs',
                    cut.status === 'pending' &&
                      'border-rose-500/30 bg-rose-500/10',
                    cut.status === 'active' &&
                      'border-emerald-500/25 bg-emerald-500/5',
                    cut.status === 'rejected' &&
                      'border-zinc-800/80 bg-zinc-900/30 opacity-60',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onSeekToSec?.(cut.start)}
                    className="min-w-0 flex-1 text-left"
                    title="Jump to retake timestamp"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] text-zinc-400">
                        {formatDuration(cut.start)}–{formatDuration(cut.end)}
                      </span>
                      <span
                        className={cn(
                          'rounded px-1 py-0.2 text-[9px] font-semibold uppercase',
                          cut.status === 'pending' &&
                            'bg-amber-400/20 text-amber-300',
                          cut.status === 'active' &&
                            'bg-emerald-500/20 text-emerald-300',
                          cut.status === 'rejected' &&
                            'bg-zinc-800 text-zinc-400',
                        )}
                      >
                        {cut.status === 'active' ? 'accepted' : cut.status}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-zinc-200">
                      {cut.note || 'Suspected retake / false start'}
                    </p>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    {cut.status !== 'active' && (
                      <button
                        type="button"
                        onClick={() => onAcceptRetake(cut.id)}
                        title="Accept retake cut"
                        className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/25"
                      >
                        <Check className="h-3 w-3" />
                        Accept
                      </button>
                    )}
                    {cut.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => onRejectRetake(cut.id)}
                        title="Reject retake cut"
                        className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[11px] font-medium text-zinc-300 transition hover:border-rose-500/40 hover:text-rose-300"
                      >
                        <X className="h-3 w-3" />
                        Reject
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Pending spelling fixes summary */}
        <div className="border-t border-zinc-800/80 pt-3">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
              <SpellCheck className="h-3 w-3 text-sky-400" />
              <span>Spelling Fixes</span>
              <span className="rounded-full bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                {pendingSpellingWords.length} pending
              </span>
            </div>

            {pendingSpellingWords.length > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onAcceptAllSpellingFixes}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20"
                >
                  <CheckCheck className="h-3 w-3" />
                  Accept All Spelling Fixes
                </button>
                <button
                  type="button"
                  onClick={onRejectAllSpellingFixes}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-300 transition hover:border-rose-500/40 hover:text-rose-300"
                >
                  <X className="h-3 w-3" />
                  Reject All
                </button>
              </div>
            )}
          </div>

          {pendingSpellingWords.length === 0 ? (
            <p className="rounded-lg border border-zinc-800/60 bg-zinc-900/30 px-3 py-2 text-[11px] text-zinc-500">
              No pending Arabic or English spelling suggestions.
            </p>
          ) : (
            <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
              {pendingSpellingWords.map((word) => (
                <div
                  key={word.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onSeekToSec?.(word.startSec)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <span className="font-mono text-[10px] text-zinc-400">
                      {formatDuration(word.startSec)}
                    </span>
                    <span dir="auto" className="truncate text-zinc-400 line-through">
                      {word.rawText}
                    </span>
                    <span className="text-zinc-500">→</span>
                    <span dir="auto" className="truncate font-medium text-sky-200">
                      {word.aiFix?.suggestedText}
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onAcceptSpellingFix(word.id)}
                      title="Accept spelling fix"
                      className="rounded border border-emerald-500/40 bg-emerald-500/15 p-1 text-emerald-300 transition hover:bg-emerald-500/25"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRejectSpellingFix(word.id)}
                      title="Reject spelling fix"
                      className="rounded border border-zinc-700 bg-zinc-900 p-1 text-zinc-300 transition hover:border-rose-500/40 hover:text-rose-300"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
