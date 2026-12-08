import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveAnchoredTime, snapToTargets } from '../anchoring.ts'
import { buildTimeline } from '../cuts.ts'
import type { CutSegment, WordTimestamp } from '../schema.ts'

const WORDS: WordTimestamp[] = [
  {
    id: 'w-1',
    sourceId: 'src-1',
    rawText: 'Hello',
    displayText: 'Hello',
    startSec: 1.0,
    endSec: 1.4,
    deleted: false,
  },
  {
    id: 'w-2',
    sourceId: 'src-1',
    rawText: 'world',
    displayText: 'world',
    startSec: 5.0,
    endSec: 5.5,
    deleted: false,
  },
]

test('resolveAnchoredTime shifts word-anchored item when earlier silence cuts change', () => {
  const shortCut: CutSegment[] = [
    {
      id: 'cut-silence-1',
      sourceId: 'src-1',
      start: 2.0,
      end: 3.0,
      reason: 'silence',
      status: 'active',
      enabled: true,
      zoomPreset: 'none',
    },
  ]

  const longerCut: CutSegment[] = [
    {
      id: 'cut-silence-1',
      sourceId: 'src-1',
      start: 2.0,
      end: 4.5,
      reason: 'silence',
      status: 'active',
      enabled: true,
      zoomPreset: 'none',
    },
  ]

  const tlBefore = buildTimeline(10, shortCut, 'edited')
  const tlAfter = buildTimeline(10, longerCut, 'edited')

  const anchoredItem = {
    anchorWordId: 'w-2',
    anchorOffsetSec: 0.2,
    timelineStartSec: 4.2,
    durationSec: 1.5,
  }
  const freeItem = {
    timelineStartSec: 4.2,
    durationSec: 1.5,
  }

  // With 1s cut (2..3), word w-2 at source 5.0s maps to 4.0s + 0.2s offset = 4.2s
  const resolvedBefore = resolveAnchoredTime(
    anchoredItem,
    WORDS,
    tlBefore.segments,
    tlBefore.totalDurationSec,
  )
  assert.equal(resolvedBefore.anchored, true)
  assert.equal(resolvedBefore.wordMissing, false)
  assert.equal(resolvedBefore.startSec, 4.2)
  assert.equal(resolvedBefore.endSec, 5.7)

  // With 2.5s cut (2..4.5), word w-2 at source 5.0s maps to 2.5s + 0.2s offset = 2.7s
  const resolvedAfter = resolveAnchoredTime(
    anchoredItem,
    WORDS,
    tlAfter.segments,
    tlAfter.totalDurationSec,
  )
  assert.equal(resolvedAfter.anchored, true)
  assert.equal(resolvedAfter.wordMissing, false)
  assert.equal(resolvedAfter.startSec, 2.7)
  assert.equal(resolvedAfter.endSec, 4.2)

  // Unanchored item stays at its fixed timelineStartSec regardless of silence cuts
  const freeBefore = resolveAnchoredTime(
    freeItem,
    WORDS,
    tlBefore.segments,
    tlBefore.totalDurationSec,
  )
  const freeAfter = resolveAnchoredTime(
    freeItem,
    WORDS,
    tlAfter.segments,
    tlAfter.totalDurationSec,
  )
  assert.equal(freeBefore.anchored, false)
  assert.equal(freeBefore.wordMissing, false)
  assert.equal(freeBefore.startSec, 4.2)
  assert.equal(freeAfter.anchored, false)
  assert.equal(freeAfter.startSec, 4.2)
})

test('resolveAnchoredTime falls back to timelineStartSec when anchored word is cut or deleted', () => {
  const cutCoveringWord: CutSegment[] = [
    {
      id: 'cut-retake',
      sourceId: 'src-1',
      start: 4.8,
      end: 5.7,
      reason: 'retake',
      status: 'active',
      enabled: true,
      zoomPreset: 'none',
    },
  ]
  const tl = buildTimeline(10, cutCoveringWord, 'edited')

  const resolvedCut = resolveAnchoredTime(
    {
      anchorWordId: 'w-2',
      anchorOffsetSec: 0,
      timelineStartSec: 3.1,
      durationSec: 2.0,
    },
    WORDS,
    tl.segments,
    tl.totalDurationSec,
  )
  assert.equal(resolvedCut.anchored, false)
  assert.equal(resolvedCut.wordMissing, true)
  assert.equal(resolvedCut.startSec, 3.1)
  assert.equal(resolvedCut.endSec, 5.1)

  const deletedWords: WordTimestamp[] = WORDS.map((w) =>
    w.id === 'w-1' ? { ...w, deleted: true } : w,
  )
  const resolvedDeleted = resolveAnchoredTime(
    {
      anchorWordId: 'w-1',
      anchorOffsetSec: 0.5,
      timelineStartSec: 1.8,
      durationSec: 1.0,
    },
    deletedWords,
    tl.segments,
    tl.totalDurationSec,
  )
  assert.equal(resolvedDeleted.anchored, false)
  assert.equal(resolvedDeleted.wordMissing, true)
  assert.equal(resolvedDeleted.startSec, 1.8)
})

test('snapToTargets snaps to nearest target within threshold', () => {
  const targets = [0, 2.5, 5.0, 7.25]

  const hit = snapToTargets(2.42, targets, 0.15)
  assert.equal(hit.snapped, true)
  assert.equal(hit.snappedSec, 2.5)

  const miss = snapToTargets(3.1, targets, 0.15)
  assert.equal(miss.snapped, false)
  assert.equal(miss.snappedSec, 3.1)
})
