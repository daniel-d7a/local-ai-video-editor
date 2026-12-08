import { type TimelineSegment, sourceToTimelineSec } from './cuts.ts'
import type { WordTimestamp } from './schema'

function roundMs(sec: number): number {
  return Math.round(sec * 1000) / 1000
}

export interface AnchorableItem {
  anchorWordId?: string
  anchorOffsetSec?: number
  timelineStartSec: number
  durationSec: number
}

export interface ResolvedAnchorTime {
  startSec: number
  endSec: number
  anchored: boolean
  wordMissing: boolean
}

/**
 * Resolve an item's timeline [startSec, endSec] against the current edited
 * segments. When `anchorWordId` is set and the word is active in
 * `editedSegments`, its start tracks the spoken word plus `anchorOffsetSec`.
 * Otherwise it falls back to `item.timelineStartSec`.
 */
export function resolveAnchoredTime(
  item: AnchorableItem,
  words: WordTimestamp[],
  editedSegments: TimelineSegment[],
  totalDurationSec: number,
): ResolvedAnchorTime {
  const safeDuration = Math.max(0, item.durationSec)
  const safeTotal = Math.max(0, totalDurationSec)

  const fallback = (wordMissing: boolean): ResolvedAnchorTime => {
    const startSec = roundMs(Math.max(0, item.timelineStartSec))
    const endSec = roundMs(Math.max(startSec, Math.min(safeTotal, startSec + safeDuration)))
    return {
      startSec,
      endSec,
      anchored: false,
      wordMissing,
    }
  }

  if (!item.anchorWordId) {
    return fallback(false)
  }

  const word = words.find((w) => w.id === item.anchorWordId)
  if (!word || word.deleted) {
    return fallback(true)
  }

  const wordSourceId = word.sourceId ?? 'src-1'
  const wordMid = (word.startSec + word.endSec) / 2
  const matchingSeg = editedSegments.find(
    (seg) =>
      (!seg.sourceId || seg.sourceId === wordSourceId) &&
      wordMid >= seg.sourceStartSec - 0.001 &&
      wordMid <= seg.sourceEndSec + 0.001,
  )

  if (!matchingSeg) {
    return fallback(true)
  }

  const mappedTime = sourceToTimelineSec(
    word.startSec,
    editedSegments,
    word.sourceId,
  )
  const startSec = roundMs(Math.max(0, mappedTime + (item.anchorOffsetSec ?? 0)))
  const endSec = roundMs(Math.max(startSec, Math.min(safeTotal, startSec + safeDuration)))

  return {
    startSec,
    endSec,
    anchored: true,
    wordMissing: false,
  }
}

/**
 * Snap `sec` to the nearest target in `targets` within `thresholdSec`.
 */
export function snapToTargets(
  sec: number,
  targets: number[],
  thresholdSec: number,
): { snappedSec: number; snapped: boolean } {
  if (thresholdSec <= 0 || targets.length === 0) {
    return { snappedSec: sec, snapped: false }
  }

  let bestTarget: number | null = null
  let bestDist = Infinity

  for (const target of targets) {
    if (!Number.isFinite(target)) continue
    const dist = Math.abs(target - sec)
    if (dist <= thresholdSec && dist < bestDist) {
      bestDist = dist
      bestTarget = target
    }
  }

  if (bestTarget === null) {
    return { snappedSec: sec, snapped: false }
  }

  return { snappedSec: roundMs(bestTarget), snapped: true }
}

/**
 * Find the nearest active word on `editedSegments` to `targetTimelineSec`
 * and compute the `anchorOffsetSec` needed to keep an item at `itemStartSec`.
 */
export function findNearestWordAnchor(
  targetTimelineSec: number,
  itemStartSec: number,
  words: WordTimestamp[],
  editedSegments: TimelineSegment[],
): { anchorWordId: string; anchorOffsetSec: number; wordText: string } | null {
  let best: {
    word: WordTimestamp
    timelineStart: number
    dist: number
  } | null = null

  for (const word of words) {
    if (word.deleted) continue
    const wordSourceId = word.sourceId ?? 'src-1'
    const wordMid = (word.startSec + word.endSec) / 2
    const seg = editedSegments.find(
      (s) =>
        (!s.sourceId || s.sourceId === wordSourceId) &&
        wordMid >= s.sourceStartSec - 0.001 &&
        wordMid <= s.sourceEndSec + 0.001,
    )
    if (!seg) continue

    const timelineStart = sourceToTimelineSec(
      word.startSec,
      editedSegments,
      word.sourceId,
    )
    const dist = Math.abs(timelineStart - targetTimelineSec)
    if (!best || dist < best.dist) {
      best = { word, timelineStart, dist }
    }
  }

  if (!best) return null

  return {
    anchorWordId: best.word.id,
    anchorOffsetSec: roundMs(itemStartSec - best.timelineStart),
    wordText: best.word.displayText,
  }
}
