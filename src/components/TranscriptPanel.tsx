import { useEffect, useRef, useState } from 'react'
import {
  Check,
  MessageSquareText,
  Pause,
  Pencil,
  Scissors,
  Sparkles,
  X,
} from 'lucide-react'
import { findCutForWord } from '~/lib/cuts'
import type { CutSegment, WordTimestamp } from '~/lib/schema'
import { cn, formatDuration } from '~/lib/utils'

interface TranscriptPanelProps {
  words: WordTimestamp[]
  cuts?: CutSegment[]
  currentTimeSec: number
  activeSourceId?: string
  isAnalyzing: boolean
  onSeekToWord: (word: WordTimestamp) => void
  onUpdateWord: (wordId: string, displayText: string) => Promise<void> | void
  onToggleCut?: (cutId: string) => void
  onToggleManualCutRange?: (
    startSec: number,
    endSec: number,
    existingCutId?: string,
    sourceId?: string,
  ) => void
  onAcceptAiFix?: (wordId: string) => void
  onRejectAiFix?: (wordId: string) => void
}

export function TranscriptPanel({
  words,
  cuts = [],
  currentTimeSec,
  activeSourceId,
  isAnalyzing,
  onSeekToWord,
  onUpdateWord,
  onToggleCut,
  onToggleManualCutRange,
  onAcceptAiFix,
  onRejectAiFix,
}: TranscriptPanelProps) {
  const [editingWordId, setEditingWordId] = useState<string | null>(null)
  const [draftText, setDraftText] = useState('')
  const [editMode, setEditMode] = useState(false)
  const [cutMode, setCutMode] = useState(false)
  const [rangeStartWordId, setRangeStartWordId] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editingWordId && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editingWordId])

  const activeWordId =
    words.find(
      (w) =>
        !w.deleted &&
        (!activeSourceId || (w.sourceId ?? 'src-1') === activeSourceId) &&
        currentTimeSec >= w.startSec &&
        currentTimeSec <= w.endSec,
    )?.id ?? null

  function startEditing(word: WordTimestamp) {
    setEditingWordId(word.id)
    setDraftText(word.displayText)
  }

  function cancelEditing() {
    setEditingWordId(null)
    setDraftText('')
  }

  async function commitEditing(word: WordTimestamp) {
    const trimmed = draftText.trim()
    setEditingWordId(null)
    if (!trimmed || trimmed === word.displayText) {
      return
    }
    await onUpdateWord(word.id, trimmed)
  }

  function handleWordCutAction(word: WordTimestamp) {
    if (!onToggleManualCutRange) return
    const wordSourceId = word.sourceId ?? 'src-1'
    const existingCut = findCutForWord(word, cuts)
    if (existingCut && existingCut.reason === 'manual' && !rangeStartWordId) {
      onToggleManualCutRange(
        word.startSec,
        word.endSec,
        existingCut.id,
        wordSourceId,
      )
      return
    }

    if (!rangeStartWordId) {
      setRangeStartWordId(word.id)
      return
    }

    const startWord = words.find((w) => w.id === rangeStartWordId)
    setRangeStartWordId(null)
    if (!startWord || (startWord.sourceId ?? 'src-1') !== wordSourceId) {
      onToggleManualCutRange(word.startSec, word.endSec, undefined, wordSourceId)
      return
    }

    const startSec = Math.min(startWord.startSec, word.startSec)
    const endSec = Math.max(startWord.endSec, word.endSec)
    onToggleManualCutRange(startSec, endSec, undefined, wordSourceId)
  }

  const silenceCuts = cuts
    .filter((c) => c.reason === 'silence')
    .sort((a, b) => a.start - b.start)

  function getSilenceGapsBetween(
    prevWord: WordTimestamp,
    nextWord: WordTimestamp,
  ) {
    const prevSourceId = prevWord.sourceId ?? 'src-1'
    const nextSourceId = nextWord.sourceId ?? 'src-1'
    if (prevSourceId !== nextSourceId) {
      return silenceCuts.filter(
        (c) =>
          (c.sourceId ?? 'src-1') === nextSourceId &&
          c.end <= nextWord.startSec + 0.15,
      )
    }
    return silenceCuts.filter(
      (c) =>
        (c.sourceId ?? 'src-1') === nextSourceId &&
        c.start >= prevWord.endSec - 0.15 &&
        c.end <= nextWord.startSec + 0.15,
    )
  }

  function renderSilencePill(cut: CutSegment) {
    const isActive = cut.status === 'active' && cut.enabled
    const dur = Math.max(0, cut.end - cut.start)
    return (
      <button
        key={cut.id}
        type="button"
        onClick={() => onToggleCut?.(cut.id)}
        title={`Silence ${dur.toFixed(2)}s (${cut.start.toFixed(2)}s–${cut.end.toFixed(2)}s) · Click to ${isActive ? 'keep' : 'cut'}`}
        className={cn(
          'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-mono text-[10px] transition select-none',
          isActive
            ? 'border-amber-400/40 bg-amber-400/15 text-amber-300 hover:bg-amber-400/25'
            : 'border-zinc-700/70 bg-zinc-900/60 text-zinc-500 line-through hover:text-zinc-300',
        )}
      >
        <Pause className="h-2.5 w-2.5" />
        {dur.toFixed(1)}s
      </button>
    )
  }

  return (
    <section className="flex flex-col rounded-xl border border-zinc-800/80 bg-zinc-900/40">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquareText className="h-4 w-4 text-amber-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            RTL Word Transcript
          </h2>
          {words.length > 0 && (
            <span className="rounded-full bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
              {words.length} words
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden text-[11px] text-zinc-500 sm:inline">
            {cutMode
              ? rangeStartWordId
                ? 'Click same word to cut, or end word for range'
                : 'Click words or ranges to mark/unmark manual cuts'
              : 'Click to seek · Shift+Click to cut · Double-click to edit'}
          </span>
          {words.length > 0 && onToggleManualCutRange && (
            <button
              type="button"
              onClick={() => {
                setCutMode((prev) => !prev)
                setEditMode(false)
                setRangeStartWordId(null)
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition',
                cutMode
                  ? 'border-rose-400/70 bg-rose-400/15 text-rose-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
              )}
              title="Toggle manual cut selection mode"
            >
              <Scissors className="h-3 w-3" />
              {cutMode ? 'Cutting On' : 'Mark Cuts'}
            </button>
          )}
          {words.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setEditMode((prev) => !prev)
                setCutMode(false)
                setRangeStartWordId(null)
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition',
                editMode
                  ? 'border-amber-400/70 bg-amber-400/15 text-amber-300'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
              )}
              title="Toggle single-click inline editing"
            >
              <Pencil className="h-3 w-3" />
              {editMode ? 'Editing On' : 'Edit Mode'}
            </button>
          )}
        </div>
      </div>

      <div className="max-h-72 overflow-y-auto p-4">
        {words.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <Sparkles className="mb-2 h-6 w-6 text-zinc-600" />
            <p className="text-sm font-medium text-zinc-300">
              {isAnalyzing
                ? 'Running Silero VAD & faster-whisper...'
                : 'No transcript yet'}
            </p>
            <p className="mt-1 max-w-md text-xs text-zinc-500">
              {isAnalyzing
                ? 'Extracting audio, detecting speech intervals, and transcribing words.'
                : 'Click "Analyze Speech" above to generate word-level Egyptian Arabic & English timestamps.'}
            </p>
          </div>
        ) : (
          <div
            dir="rtl"
            style={{ unicodeBidi: 'plaintext' }}
            className="flex flex-wrap items-baseline gap-x-1.5 gap-y-2 leading-loose"
          >
            {words.length > 0 &&
              silenceCuts
                .filter(
                  (c) =>
                    (c.sourceId ?? 'src-1') === (words[0].sourceId ?? 'src-1') &&
                    c.end <= words[0].startSec + 0.15,
                )
                .map((c) => renderSilencePill(c))}

            {words.map((word, index) => {
              const isActive = word.id === activeWordId
              const isEditing = word.id === editingWordId
              const isModified = word.displayText !== word.rawText
              const pendingAiFix =
                word.aiFix?.status === 'pending' ? word.aiFix : null
              const activeCut = findCutForWord(word, cuts)
              const isRangeStart = word.id === rangeStartWordId
              const prevWord = index > 0 ? words[index - 1] : null
              const gapsBefore = prevWord
                ? getSilenceGapsBetween(prevWord, word)
                : []

              if (isEditing) {
                return (
                  <input
                    key={word.id}
                    ref={inputRef}
                    type="text"
                    dir="auto"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    onBlur={() => void commitEditing(word)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void commitEditing(word)
                      } else if (e.key === 'Escape') {
                        e.preventDefault()
                        cancelEditing()
                      }
                    }}
                    style={{
                      width: `${Math.max(draftText.length + 2, 4)}ch`,
                    }}
                    className="rounded-md border border-amber-400 bg-zinc-950 px-2 py-0.5 text-sm font-medium text-zinc-100 focus:outline-none"
                  />
                )
              }

              return (
                <span key={word.id} className="contents">
                  {gapsBefore.map((gap) => renderSilencePill(gap))}
                  <button
                    type="button"
                    onClick={(e) => {
                      if (cutMode || e.shiftKey) {
                        handleWordCutAction(word)
                      } else if (editMode) {
                        startEditing(word)
                      } else {
                        onSeekToWord(word)
                      }
                    }}
                    onDoubleClick={() => {
                      if (!cutMode) startEditing(word)
                    }}
                    title={`${formatDuration(word.startSec)} – ${formatDuration(word.endSec)}${isModified ? ` (raw: ${word.rawText})` : ''}${pendingAiFix ? ` · AI fix: ${word.rawText} -> ${pendingAiFix.suggestedText}` : ''}${activeCut ? ` · Cut (${activeCut.reason})` : ''}`}
                    style={{ unicodeBidi: 'plaintext' }}
                    className={cn(
                      'group relative inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-sm transition select-none',
                      word.deleted && 'line-through opacity-40',
                      activeCut &&
                        'line-through opacity-60 ' +
                          (activeCut.reason === 'retake'
                            ? 'bg-rose-500/15 text-rose-300 decoration-rose-400'
                            : activeCut.reason === 'silence'
                              ? 'bg-amber-400/15 text-amber-300 decoration-amber-400'
                              : 'bg-zinc-700/50 text-zinc-400 decoration-zinc-400'),
                      isRangeStart &&
                        'ring-2 ring-rose-400/80 ring-offset-1 ring-offset-zinc-950',
                      pendingAiFix &&
                        !activeCut &&
                        'bg-sky-500/10 ring-1 ring-sky-400/50',
                      isActive && !activeCut
                        ? 'bg-amber-400/25 font-semibold text-amber-200 ring-1 ring-amber-400/60'
                        : !activeCut &&
                            'text-zinc-200 hover:bg-zinc-800/80 hover:text-zinc-50',
                      isModified &&
                        !isActive &&
                        !activeCut &&
                        'underline decoration-amber-400/50 decoration-dotted underline-offset-4',
                    )}
                  >
                    {word.displayText}
                    {activeCut && (
                      <span
                        className={cn(
                          'rounded px-1 text-[9px] font-semibold uppercase no-underline',
                          activeCut.reason === 'retake'
                            ? 'bg-rose-500/30 text-rose-200'
                            : activeCut.reason === 'silence'
                              ? 'bg-amber-400/30 text-amber-200'
                              : 'bg-zinc-600/60 text-zinc-200',
                        )}
                      >
                        {activeCut.reason === 'retake'
                          ? 'R'
                          : activeCut.reason === 'silence'
                            ? 'SIL'
                            : 'CUT'}
                      </span>
                    )}
                  </button>
                  {pendingAiFix && (
                    <span
                      dir="ltr"
                      className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[11px] text-sky-200"
                    >
                      <span dir="auto" className="text-zinc-400 line-through">
                        {word.rawText}
                      </span>
                      <span className="text-sky-400">-&gt;</span>
                      <span dir="auto" className="font-medium text-sky-100">
                        {pendingAiFix.suggestedText}
                      </span>
                      {onAcceptAiFix && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onAcceptAiFix(word.id)
                          }}
                          title="Accept AI spelling fix"
                          className="rounded bg-emerald-500/20 p-0.5 text-emerald-300 transition hover:bg-emerald-500/35"
                        >
                          <Check className="h-2.5 w-2.5" />
                        </button>
                      )}
                      {onRejectAiFix && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onRejectAiFix(word.id)
                          }}
                          title="Reject AI spelling fix"
                          className="rounded bg-zinc-800/80 p-0.5 text-zinc-400 transition hover:bg-rose-500/25 hover:text-rose-300"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </span>
                  )}
                </span>
              )
            })}

            {words.length > 0 &&
              silenceCuts
                .filter(
                  (c) =>
                    (c.sourceId ?? 'src-1') ===
                      (words[words.length - 1].sourceId ?? 'src-1') &&
                    c.start >= words[words.length - 1].endSec - 0.15,
                )
                .map((c) => renderSilencePill(c))}
          </div>
        )}
      </div>
    </section>
  )
}
