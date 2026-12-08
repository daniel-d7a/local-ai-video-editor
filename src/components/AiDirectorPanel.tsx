import { type FormEvent, useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  CheckCheck,
  ImagePlus,
  LayoutTemplate,
  Loader2,
  Redo2,
  RefreshCw,
  Send,
  Sparkles,
  Undo2,
  Volume2,
  Wand2,
  X,
  ZoomIn,
} from 'lucide-react'
import type {
  AiDirectorPatchStatus,
  ProposedAiDirectorPatch,
} from '~/lib/opencode'
import { cn, formatDuration } from '~/lib/utils'

interface OpencodeHealthState {
  status: 'checking' | 'connected' | 'offline'
  baseUrl?: string
  error?: string
}

export interface AiDirectorPanelProps {
  patch: ProposedAiDirectorPatch | null
  hasWords: boolean
  isGenerating: boolean
  error: string | null
  canUndo: boolean
  canRedo: boolean
  onAutoSuggest: () => Promise<void> | void
  onSubmitPrompt: (prompt: string) => Promise<void> | void
  onAcceptOverlay: (patchId: string) => void
  onRejectOverlay: (patchId: string) => void
  onAcceptCutPolish: (patchId: string) => void
  onRejectCutPolish: (patchId: string) => void
  onAcceptSfxClip: (patchId: string) => void
  onRejectSfxClip: (patchId: string) => void
  onAcceptAll: () => void
  onClearPatch?: () => void
  onSeekToSec?: (sec: number) => void
  onUndo: () => void
  onRedo: () => void
}

function StatusBadge({ status }: { status: AiDirectorPatchStatus }) {
  return (
    <span
      className={cn(
        'rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase',
        status === 'pending' && 'bg-amber-400/20 text-amber-300',
        status === 'accepted' && 'bg-emerald-500/20 text-emerald-300',
        status === 'rejected' && 'bg-zinc-800 text-zinc-400',
      )}
    >
      {status}
    </span>
  )
}

export function AiDirectorPanel({
  patch,
  hasWords,
  isGenerating,
  error,
  canUndo,
  canRedo,
  onAutoSuggest,
  onSubmitPrompt,
  onAcceptOverlay,
  onRejectOverlay,
  onAcceptCutPolish,
  onRejectCutPolish,
  onAcceptSfxClip,
  onRejectSfxClip,
  onAcceptAll,
  onClearPatch,
  onSeekToSec,
  onUndo,
  onRedo,
}: AiDirectorPanelProps) {
  const [health, setHealth] = useState<OpencodeHealthState>({
    status: 'checking',
  })
  const [promptInput, setPromptInput] = useState('')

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

  const isConnected = health.status === 'connected'

  const overlays = patch?.visualOverlays ?? []
  const cutPolishes = patch?.cutPolish ?? []
  const sfxClips = patch?.sfxClips ?? []

  const totalCount = overlays.length + cutPolishes.length + sfxClips.length
  const pendingCount =
    overlays.filter((o) => o.status === 'pending').length +
    cutPolishes.filter((c) => c.status === 'pending').length +
    sfxClips.filter((s) => s.status === 'pending').length

  const handlePromptSubmit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = promptInput.trim()
    if (!trimmed || !isConnected || !hasWords || isGenerating) return
    void onSubmitPrompt(trimmed)
    setPromptInput('')
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wand2 className="h-3.5 w-3.5 text-amber-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            AI Director &amp; Visuals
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

      {/* OpenCode server connection bar + Auto-Suggest CTA */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/50 px-3 py-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
              health.status === 'connected' &&
                'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30',
              health.status === 'offline' &&
                'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30',
              health.status === 'checking' && 'bg-zinc-800 text-zinc-300',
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
            onClick={() => void onAutoSuggest()}
            disabled={!isConnected || !hasWords || isGenerating}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-400 px-2.5 py-1 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isGenerating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {isGenerating ? 'Thinking...' : 'Auto-Suggest Visuals & Polish'}
          </button>
        </div>
      </div>

      {/* Prompt / Chat Input */}
      <form onSubmit={handlePromptSubmit} className="mb-3 flex gap-2">
        <input
          type="text"
          value={promptInput}
          onChange={(e) => setPromptInput(e.target.value)}
          disabled={!isConnected || !hasWords || isGenerating}
          placeholder="Ask AI Director... e.g. Add an architecture diagram for Docker + FastAPI where I explain the backend"
          className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-900/80 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-amber-400/60 disabled:cursor-not-allowed disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={
            !isConnected || !hasWords || isGenerating || !promptInput.trim()
          }
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 transition hover:border-amber-400/50 hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isGenerating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Send className="h-3.5 w-3.5" />
          )}
          Submit
        </button>
      </form>

      {error && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Proposed Patches Review Queue */}
      {totalCount === 0 ? (
        <p className="rounded-lg border border-zinc-800/60 bg-zinc-900/30 px-3 py-2 text-[11px] text-zinc-500">
          {hasWords
            ? 'Run Auto-Suggest Visuals & Polish or send a prompt to generate reviewable placeholders, diagrams, zoom polish, and SFX.'
            : 'Analyze speech first to enable AI Director suggestions.'}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2">
            <div className="flex items-center gap-2 text-[11px] text-zinc-300">
              <span className="font-medium">Proposed Patch</span>
              <span className="rounded-full bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                {pendingCount} pending / {totalCount} total
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {pendingCount > 0 && (
                <button
                  type="button"
                  onClick={onAcceptAll}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20"
                >
                  <CheckCheck className="h-3 w-3" />
                  Accept All
                </button>
              )}
              {onClearPatch && (
                <button
                  type="button"
                  onClick={onClearPatch}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Visual Overlays (Placeholders & Diagrams) */}
          {overlays.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                <LayoutTemplate className="h-3 w-3 text-sky-400" />
                <span>Visual Overlays ({overlays.length})</span>
              </div>
              <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                {overlays.map((item) => {
                  const isPlaceholder = item.overlay.kind === 'placeholder'
                  const titleText = isPlaceholder
                    ? item.overlay.placeholder?.prompt || 'Placeholder slot'
                    : `${item.overlay.diagram?.template ?? 'diagram'} diagram`
                  return (
                    <div
                      key={item.id}
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs',
                        item.status === 'pending' &&
                          'border-sky-500/30 bg-sky-500/10',
                        item.status === 'accepted' &&
                          'border-emerald-500/25 bg-emerald-500/5',
                        item.status === 'rejected' &&
                          'border-zinc-800/80 bg-zinc-900/30 opacity-60',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          onSeekToSec?.(item.overlay.timelineStartSec)
                        }
                        className="min-w-0 flex-1 text-left"
                        title="Jump to overlay timestamp"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] text-zinc-400">
                            {formatDuration(item.overlay.timelineStartSec)} ·{' '}
                            {item.overlay.durationSec.toFixed(1)}s
                          </span>
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase',
                              isPlaceholder
                                ? 'bg-violet-500/20 text-violet-300'
                                : 'bg-sky-500/20 text-sky-300',
                            )}
                          >
                            {isPlaceholder ? (
                              <>
                                <ImagePlus className="h-2.5 w-2.5" />
                                Placeholder (
                                {item.overlay.placeholder?.suggestedKind ??
                                  'image'}
                                )
                              </>
                            ) : (
                              <>
                                <LayoutTemplate className="h-2.5 w-2.5" />
                                {item.overlay.diagram?.template}
                              </>
                            )}
                          </span>
                          <span className="rounded bg-zinc-800 px-1 py-0.5 text-[9px] text-zinc-300">
                            {item.overlay.layout}
                          </span>
                          <StatusBadge status={item.status} />
                        </div>
                        <p className="truncate text-[11px] font-medium text-zinc-100">
                          {titleText}
                        </p>
                        <p className="truncate text-[10px] text-zinc-400">
                          {item.reason}
                        </p>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        {item.status !== 'accepted' && (
                          <button
                            type="button"
                            onClick={() => onAcceptOverlay(item.id)}
                            title="Accept overlay"
                            className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/25"
                          >
                            <Check className="h-3 w-3" />
                            Accept
                          </button>
                        )}
                        {item.status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() => onRejectOverlay(item.id)}
                            title="Reject overlay"
                            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[11px] font-medium text-zinc-300 transition hover:border-rose-500/40 hover:text-rose-300"
                          >
                            <X className="h-3 w-3" />
                            Reject
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Opt-In Cut Polish */}
          {cutPolishes.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                <ZoomIn className="h-3 w-3 text-amber-400" />
                <span>Opt-In Cut Polish ({cutPolishes.length})</span>
              </div>
              <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                {cutPolishes.map((item) => (
                  <div
                    key={item.id}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs',
                      item.status === 'pending' &&
                        'border-amber-500/30 bg-amber-500/10',
                      item.status === 'accepted' &&
                        'border-emerald-500/25 bg-emerald-500/5',
                      item.status === 'rejected' &&
                        'border-zinc-800/80 bg-zinc-900/30 opacity-60',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (item.startSec !== undefined) {
                          onSeekToSec?.(item.startSec)
                        }
                      }}
                      className="min-w-0 flex-1 text-left"
                      title="Jump to cut timestamp"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.startSec !== undefined && (
                          <span className="font-mono text-[10px] text-zinc-400">
                            {formatDuration(item.startSec)}
                          </span>
                        )}
                        <span className="rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-amber-300">
                          Zoom {item.zoomPreset}
                        </span>
                        {item.cutSfxAssetId && (
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] text-zinc-300">
                            SFX: {item.cutSfxAssetId}
                          </span>
                        )}
                        <StatusBadge status={item.status} />
                      </div>
                      <p className="truncate text-[11px] text-zinc-200">
                        {item.reason}
                      </p>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      {item.status !== 'accepted' && (
                        <button
                          type="button"
                          onClick={() => onAcceptCutPolish(item.id)}
                          title="Accept cut polish"
                          className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/25"
                        >
                          <Check className="h-3 w-3" />
                          Accept
                        </button>
                      )}
                      {item.status !== 'rejected' && (
                        <button
                          type="button"
                          onClick={() => onRejectCutPolish(item.id)}
                          title="Reject cut polish"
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
            </div>
          )}

          {/* SFX Clips */}
          {sfxClips.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
                <Volume2 className="h-3 w-3 text-emerald-400" />
                <span>SFX Clips ({sfxClips.length})</span>
              </div>
              <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                {sfxClips.map((item) => (
                  <div
                    key={item.id}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs',
                      item.status === 'pending' &&
                        'border-emerald-500/30 bg-emerald-500/10',
                      item.status === 'accepted' &&
                        'border-emerald-500/25 bg-emerald-500/5',
                      item.status === 'rejected' &&
                        'border-zinc-800/80 bg-zinc-900/30 opacity-60',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSeekToSec?.(item.clip.timelineStartSec)}
                      className="min-w-0 flex-1 text-left"
                      title="Jump to SFX timestamp"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10px] text-zinc-400">
                          {formatDuration(item.clip.timelineStartSec)} ·{' '}
                          {item.clip.durationSec.toFixed(1)}s
                        </span>
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                          {item.clip.assetPath}
                        </span>
                        <StatusBadge status={item.status} />
                      </div>
                      <p className="truncate text-[11px] font-medium text-zinc-100">
                        {item.clip.label}
                      </p>
                      <p className="truncate text-[10px] text-zinc-400">
                        {item.reason}
                      </p>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      {item.status !== 'accepted' && (
                        <button
                          type="button"
                          onClick={() => onAcceptSfxClip(item.id)}
                          title="Accept SFX clip"
                          className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/25"
                        >
                          <Check className="h-3 w-3" />
                          Accept
                        </button>
                      )}
                      {item.status !== 'rejected' && (
                        <button
                          type="button"
                          onClick={() => onRejectSfxClip(item.id)}
                          title="Reject SFX clip"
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
            </div>
          )}
        </div>
      )}
    </div>
  )
}
