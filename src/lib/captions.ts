import type { CutSegment, WordTimestamp } from '~/lib/schema'

export interface CaptionTimelineSegment {
  sourceId?: string
  sourceStartSec: number
  sourceEndSec: number
  timelineStartSec: number
  timelineEndSec: number
}

export interface CaptionWord {
  id: string
  sourceId?: string
  text: string
  startSec: number
  endSec: number
  sourceStartSec: number
  sourceEndSec: number
}

export interface CaptionChunk {
  id: string
  words: CaptionWord[]
  startSec: number
  endSec: number
}

export interface BiDiToken {
  text: string
  dir: 'rtl' | 'ltr'
}

const GAP_BREAK_SEC = 0.6

function isWordInActiveCut(word: WordTimestamp, activeCuts: CutSegment[]): boolean {
  const mid = (word.startSec + word.endSec) / 2
  const wordSourceId = word.sourceId ?? 'src-1'
  return activeCuts.some((cut) => {
    if (word.sourceId && cut.sourceId && cut.sourceId !== wordSourceId) {
      return false
    }
    return mid >= cut.start && mid <= cut.end
  })
}

/**
 * Excludes words that are marked `deleted` or whose midpoint falls inside an
 * active, enabled cut segment.
 */
export function filterActiveWords(
  words: WordTimestamp[],
  cuts: CutSegment[],
): WordTimestamp[] {
  const activeCuts = cuts.filter((cut) => cut.status === 'active' && cut.enabled)
  return words.filter((word) => {
    if (word.deleted) return false
    if (activeCuts.length > 0 && isWordInActiveCut(word, activeCuts)) {
      return false
    }
    return true
  })
}

function mapWordToTimeline(
  word: WordTimestamp,
  segments: CaptionTimelineSegment[],
): CaptionWord | null {
  const mid = (word.startSec + word.endSec) / 2
  const wordSourceId = word.sourceId ?? 'src-1'
  const seg = segments.find((s) => {
    if (s.sourceId && s.sourceId !== wordSourceId) return false
    return mid >= s.sourceStartSec - 0.001 && mid <= s.sourceEndSec + 0.001
  })
  if (!seg) return null

  const clampedStart = Math.max(
    seg.sourceStartSec,
    Math.min(seg.sourceEndSec, word.startSec),
  )
  const clampedEnd = Math.max(
    clampedStart,
    Math.min(seg.sourceEndSec, word.endSec),
  )

  const timelineStart = seg.timelineStartSec + (clampedStart - seg.sourceStartSec)
  const timelineEnd = seg.timelineStartSec + (clampedEnd - seg.sourceStartSec)

  return {
    id: word.id,
    sourceId: wordSourceId,
    text: word.displayText,
    startSec: timelineStart,
    endSec: timelineEnd,
    sourceStartSec: word.startSec,
    sourceEndSec: word.endSec,
  }
}

/**
 * Groups active words into chunks of 2..5 words, breaking early when there is a
 * pause larger than 0.6s between consecutive words.
 *
 * When `segments` (from the edited timeline) are provided, each word's
 * `startSec`/`endSec` is mapped from source time to timeline time.
 */
export function buildCaptionChunks(
  words: WordTimestamp[],
  wordsPerChunk: number,
  segments?: CaptionTimelineSegment[],
): CaptionChunk[] {
  const maxWords = Math.max(2, Math.min(5, Math.round(wordsPerChunk)))

  const mappedWords: CaptionWord[] = []
  for (const word of words) {
    if (word.deleted) continue
    const text = word.displayText.trim()
    if (!text) continue

    if (segments) {
      const mapped = mapWordToTimeline(word, segments)
      if (mapped) {
        mappedWords.push({ ...mapped, text })
      }
    } else {
      mappedWords.push({
        id: word.id,
        text,
        startSec: word.startSec,
        endSec: word.endSec,
        sourceStartSec: word.startSec,
        sourceEndSec: word.endSec,
      })
    }
  }

  mappedWords.sort((a, b) => a.startSec - b.startSec)

  const chunks: CaptionChunk[] = []
  let current: CaptionWord[] = []

  const flushChunk = () => {
    if (current.length === 0) return
    const first = current[0]
    const last = current[current.length - 1]
    chunks.push({
      id: `chunk-${first.id}-${last.id}`,
      words: current,
      startSec: first.startSec,
      endSec: last.endSec,
    })
    current = []
  }

  for (const word of mappedWords) {
    if (current.length > 0) {
      const prev = current[current.length - 1]
      const sourceChanged =
        Boolean(word.sourceId && prev.sourceId && word.sourceId !== prev.sourceId)
      const sourceGap = word.sourceStartSec - prev.sourceEndSec
      const timelineGap = word.startSec - prev.endSec
      if (
        sourceChanged ||
        current.length >= maxWords ||
        sourceGap > GAP_BREAK_SEC ||
        timelineGap > GAP_BREAK_SEC
      ) {
        flushChunk()
      }
    }
    current.push(word)
  }

  flushChunk()
  return chunks
}

export function getActiveCaptionChunk(
  chunks: CaptionChunk[],
  currentTimeSec: number,
): CaptionChunk | null {
  for (const chunk of chunks) {
    if (currentTimeSec >= chunk.startSec && currentTimeSec <= chunk.endSec) {
      return chunk
    }
  }
  return null
}

export function getActiveWordId(
  chunk: CaptionChunk,
  currentTimeSec: number,
): string | null {
  for (const word of chunk.words) {
    if (currentTimeSec >= word.startSec && currentTimeSec <= word.endSec) {
      return word.id
    }
  }
  // During micro-pauses (< 0.6s) between words in the same chunk, keep the
  // most recently started word highlighted to avoid flicker.
  let lastStarted: CaptionWord | null = null
  for (const word of chunk.words) {
    if (word.startSec <= currentTimeSec) {
      lastStarted = word
    }
  }
  return lastStarted?.id ?? null
}

// Matches contiguous Latin/digit tech tokens (e.g. React, v2.0, C++, Next.js,
// GPT-4o, 100%, $50) including multi-word LTR phrases separated by spaces.
const LTR_TOKEN_REGEX =
  /(?:\$)?[A-Za-z0-9\u00C0-\u024F][A-Za-z0-9\u00C0-\u024F._\-/+:#@&*%]*[A-Za-z0-9\u00C0-\u024F+#%]|(?:\$)?[A-Za-z0-9\u00C0-\u024F]/g

/**
 * Splits text into `'ltr'` tokens (Latin letters, numbers, and tech symbols)
 * and `'rtl'` tokens (Arabic text and surrounding punctuation) so RTL lines can
 * isolate LTR tokens with `<span dir="ltr" style={{ unicodeBidi: 'isolate' }}>`.
 */
export function splitBiDiTokens(text: string): BiDiToken[] {
  if (!text) return []

  const rawTokens: BiDiToken[] = []
  let lastIndex = 0

  for (const match of text.matchAll(LTR_TOKEN_REGEX)) {
    const matchIndex = match.index ?? 0
    if (matchIndex > lastIndex) {
      rawTokens.push({
        text: text.slice(lastIndex, matchIndex),
        dir: 'rtl',
      })
    }
    rawTokens.push({
      text: match[0],
      dir: 'ltr',
    })
    lastIndex = matchIndex + match[0].length
  }

  if (lastIndex < text.length) {
    rawTokens.push({
      text: text.slice(lastIndex),
      dir: 'rtl',
    })
  }

  // Merge consecutive LTR tokens separated only by horizontal whitespace so
  // multi-word English phrases (e.g. "React 19") preserve left-to-right order.
  const merged: BiDiToken[] = []
  for (let i = 0; i < rawTokens.length; i++) {
    const token = rawTokens[i]
    const prev = merged[merged.length - 1]
    const next = rawTokens[i + 1]

    if (
      token.dir === 'rtl' &&
      /^[ \t]+$/.test(token.text) &&
      prev?.dir === 'ltr' &&
      next?.dir === 'ltr'
    ) {
      prev.text += token.text + next.text
      i++
      continue
    }

    if (prev && prev.dir === token.dir) {
      prev.text += token.text
    } else {
      merged.push({ ...token })
    }
  }

  return merged
}
