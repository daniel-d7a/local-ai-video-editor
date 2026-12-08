import type {
  CutSegment,
  CutZoomPreset,
  Project,
  SilenceSettings,
  TimeInterval,
  VideoClip,
  WordTimestamp,
} from './schema'

export type PreviewMode = 'edited' | 'full'

export interface TimelineSegment {
  id: string
  clipId?: string
  sourceId?: string
  videoSrc?: string
  cropOffsetX?: number
  zoomPreset?: CutZoomPreset
  cutSfxAssetId?: string
  sourceStartSec: number
  sourceEndSec: number
  timelineStartSec: number
  timelineEndSec: number
  durationSec: number
}

export interface BuiltTimeline {
  previewMode: PreviewMode
  segments: TimelineSegment[]
  activeCuts: CutSegment[]
  unifiedCuts?: CutSegment[]
  totalDurationSec: number
  sourceDurationSec: number
}

function roundMs(sec: number): number {
  return Math.round(sec * 1000) / 1000
}

/**
 * Derive non-destructive silence cut segments from cached Silero VAD speech intervals.
 * Expands each speech interval by padBeforeSec / padAfterSec, merges overlapping speech
 * intervals, and turns remaining gaps >= minSilenceSec into active silence cuts.
 */
export function deriveSilenceCuts(
  speechIntervals: TimeInterval[],
  durationSec: number,
  silenceSettings: SilenceSettings,
  sourceId?: string,
): CutSegment[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return []
  }

  const { minSilenceSec, padBeforeSec, padAfterSec } = silenceSettings
  const idPrefix = sourceId ? `silence-${sourceId}` : 'silence'

  if (speechIntervals.length === 0) {
    if (durationSec >= minSilenceSec) {
      return [
        {
          id: `${idPrefix}-0-0-${Math.round(durationSec * 1000)}`,
          ...(sourceId ? { sourceId } : {}),
          start: 0,
          end: roundMs(durationSec),
          reason: 'silence',
          status: 'active',
          enabled: true,
          zoomPreset: 'none',
        },
      ]
    }
    return []
  }

  const expanded = speechIntervals
    .map((interval) => ({
      start: Math.max(0, interval.startSec - padBeforeSec),
      end: Math.min(durationSec, interval.endSec + padAfterSec),
    }))
    .filter((interval) => interval.end > interval.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)

  if (expanded.length === 0) {
    return []
  }

  const mergedSpeech: Array<{ start: number; end: number }> = [expanded[0]]
  for (let i = 1; i < expanded.length; i++) {
    const prev = mergedSpeech[mergedSpeech.length - 1]
    const curr = expanded[i]
    if (curr.start <= prev.end + 1e-6) {
      prev.end = Math.max(prev.end, curr.end)
    } else {
      mergedSpeech.push({ start: curr.start, end: curr.end })
    }
  }

  const gaps: Array<{ start: number; end: number }> = []

  if (mergedSpeech[0].start > 0) {
    gaps.push({ start: 0, end: mergedSpeech[0].start })
  }

  for (let i = 0; i < mergedSpeech.length - 1; i++) {
    const gapStart = mergedSpeech[i].end
    const gapEnd = mergedSpeech[i + 1].start
    if (gapEnd > gapStart) {
      gaps.push({ start: gapStart, end: gapEnd })
    }
  }

  const lastSpeechEnd = mergedSpeech[mergedSpeech.length - 1].end
  if (lastSpeechEnd < durationSec) {
    gaps.push({ start: lastSpeechEnd, end: durationSec })
  }

  return gaps
    .filter((gap) => gap.end - gap.start >= minSilenceSec - 1e-6)
    .map((gap, index) => {
      const start = roundMs(gap.start)
      const end = roundMs(gap.end)
      return {
        id: `${idPrefix}-${index}-${Math.round(start * 1000)}-${Math.round(end * 1000)}`,
        ...(sourceId ? { sourceId } : {}),
        start,
        end,
        reason: 'silence' as const,
        status: 'active' as const,
        enabled: true,
        zoomPreset: 'none' as const,
      }
    })
}

/**
 * Replace silence cuts while preserving manual, retake, and transcript cuts.
 */
export function mergeSilenceCuts(
  existingCuts: CutSegment[],
  nextSilenceCuts: CutSegment[],
): CutSegment[] {
  const nonSilence = existingCuts.filter((cut) => cut.reason !== 'silence')
  return [...nonSilence, ...nextSilenceCuts].sort(
    (a, b) => a.start - b.start || a.end - b.end,
  )
}

/**
 * Replace silence cuts for a specific sourceId while preserving other sources' cuts
 * and all manual, retake, and transcript cuts.
 */
export function mergeSilenceCutsForSource(
  existingCuts: CutSegment[],
  nextSilenceCuts: CutSegment[],
  sourceId: string,
): CutSegment[] {
  const kept = existingCuts.filter((cut) => {
    const cutSourceId = cut.sourceId ?? 'src-1'
    return cut.reason !== 'silence' || cutSourceId !== sourceId
  })
  return [...kept, ...nextSilenceCuts].sort(
    (a, b) => a.start - b.start || a.end - b.end,
  )
}

/**
 * Filter and sort active cuts clamped to [0, durationSec].
 */
export function getActiveCuts(
  cuts: CutSegment[],
  durationSec: number,
): CutSegment[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return []
  }

  return cuts
    .filter((cut) => cut.status === 'active' && cut.enabled)
    .map((cut) => ({
      ...cut,
      start: Math.max(0, Math.min(durationSec, cut.start)),
      end: Math.max(0, Math.min(durationSec, cut.end)),
    }))
    .filter((cut) => cut.end > cut.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)
}

/**
 * Build a timeline for either 'edited' (active cuts removed) or 'full' (entire source).
 */
export function buildTimeline(
  durationSec: number,
  cuts: CutSegment[],
  previewMode: PreviewMode,
): BuiltTimeline {
  const safeDuration =
    Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0
  const activeCuts = getActiveCuts(cuts, safeDuration)

  if (safeDuration === 0) {
    return {
      previewMode,
      segments: [],
      activeCuts: [],
      totalDurationSec: 0,
      sourceDurationSec: 0,
    }
  }

  if (previewMode === 'full') {
    return {
      previewMode,
      segments: [
        {
          id: 'full-0',
          sourceStartSec: 0,
          sourceEndSec: safeDuration,
          timelineStartSec: 0,
          timelineEndSec: safeDuration,
          durationSec: safeDuration,
        },
      ],
      activeCuts,
      totalDurationSec: safeDuration,
      sourceDurationSec: safeDuration,
    }
  }

  // Merge overlapping/adjacent active cuts before subtracting from [0, safeDuration]
  const mergedCuts: Array<{
    start: number
    end: number
    zoomPreset?: CutZoomPreset
    cutSfxAssetId?: string
  }> = []
  for (const cut of activeCuts) {
    const prev = mergedCuts[mergedCuts.length - 1]
    if (prev && cut.start <= prev.end + 1e-4) {
      prev.end = Math.max(prev.end, cut.end)
      if (cut.zoomPreset && cut.zoomPreset !== 'none') {
        prev.zoomPreset = cut.zoomPreset
      }
      if (cut.cutSfxAssetId) {
        prev.cutSfxAssetId = cut.cutSfxAssetId
      }
    } else {
      mergedCuts.push({
        start: cut.start,
        end: cut.end,
        zoomPreset: cut.zoomPreset,
        cutSfxAssetId: cut.cutSfxAssetId,
      })
    }
  }

  const keptIntervals: Array<{
    start: number
    end: number
    zoomPreset?: CutZoomPreset
    cutSfxAssetId?: string
  }> = []
  let sourceCursor = 0
  let pendingZoomPreset: CutZoomPreset | undefined
  let pendingCutSfxAssetId: string | undefined

  for (const cut of mergedCuts) {
    if (cut.start > sourceCursor) {
      keptIntervals.push({
        start: sourceCursor,
        end: cut.start,
        zoomPreset: pendingZoomPreset,
        cutSfxAssetId: pendingCutSfxAssetId,
      })
      pendingZoomPreset = undefined
      pendingCutSfxAssetId = undefined
    }
    sourceCursor = Math.max(sourceCursor, cut.end)
    if (cut.zoomPreset && cut.zoomPreset !== 'none') {
      pendingZoomPreset = cut.zoomPreset
    }
    if (cut.cutSfxAssetId) {
      pendingCutSfxAssetId = cut.cutSfxAssetId
    }
  }

  if (sourceCursor < safeDuration) {
    keptIntervals.push({
      start: sourceCursor,
      end: safeDuration,
      zoomPreset: pendingZoomPreset,
      cutSfxAssetId: pendingCutSfxAssetId,
    })
  }

  const segments: TimelineSegment[] = []
  let timelineCursor = 0

  for (let i = 0; i < keptIntervals.length; i++) {
    const interval = keptIntervals[i]
    const segDuration = interval.end - interval.start
    // Ignore sub-20ms slivers so Remotion sequences always have >= 1 frame
    if (segDuration < 0.02) {
      continue
    }
    const timelineStartSec = roundMs(timelineCursor)
    const timelineEndSec = roundMs(timelineCursor + segDuration)
    segments.push({
      id: `seg-${i}-${Math.round(interval.start * 1000)}`,
      zoomPreset: interval.zoomPreset ?? 'none',
      ...(interval.cutSfxAssetId ? { cutSfxAssetId: interval.cutSfxAssetId } : {}),
      sourceStartSec: roundMs(interval.start),
      sourceEndSec: roundMs(interval.end),
      timelineStartSec,
      timelineEndSec,
      durationSec: roundMs(segDuration),
    })
    timelineCursor += segDuration
  }

  return {
    previewMode,
    segments,
    activeCuts,
    totalDurationSec: roundMs(timelineCursor),
    sourceDurationSec: safeDuration,
  }
}

/**
 * Convert a source video timestamp (seconds) to its position on the given timeline.
 */
export function sourceToTimelineSec(
  sourceSec: number,
  segments: TimelineSegment[],
  sourceId?: string,
): number {
  const matchingSegments = sourceId
    ? segments.filter((seg) => !seg.sourceId || seg.sourceId === sourceId)
    : segments

  if (matchingSegments.length === 0) return 0
  if (sourceSec <= matchingSegments[0].sourceStartSec) {
    return matchingSegments[0].timelineStartSec
  }

  for (let i = 0; i < matchingSegments.length; i++) {
    const seg = matchingSegments[i]
    if (sourceSec >= seg.sourceStartSec && sourceSec <= seg.sourceEndSec) {
      return roundMs(seg.timelineStartSec + (sourceSec - seg.sourceStartSec))
    }
    // If sourceSec falls inside a cut between seg and the next segment, snap to the cut boundary
    const next = matchingSegments[i + 1]
    if (next && sourceSec > seg.sourceEndSec && sourceSec < next.sourceStartSec) {
      return next.timelineStartSec
    }
  }

  return matchingSegments[matchingSegments.length - 1].timelineEndSec
}

/**
 * Convert a timeline playback timestamp (seconds) back to the source video timestamp.
 */
export function timelineToSourceSec(
  timelineSec: number,
  segments: TimelineSegment[],
): number {
  if (segments.length === 0) return 0
  if (timelineSec <= segments[0].timelineStartSec) {
    return segments[0].sourceStartSec
  }

  for (const seg of segments) {
    if (timelineSec >= seg.timelineStartSec && timelineSec <= seg.timelineEndSec) {
      return roundMs(seg.sourceStartSec + (timelineSec - seg.timelineStartSec))
    }
  }

  return segments[segments.length - 1].sourceEndSec
}

/**
 * Find the active cut covering a given source timestamp, if any.
 */
export function findCutAtSourceTime(
  sourceSec: number,
  cuts: CutSegment[],
): CutSegment | null {
  for (const cut of cuts) {
    if (
      cut.status === 'active' &&
      cut.enabled &&
      sourceSec >= cut.start &&
      sourceSec <= cut.end
    ) {
      return cut
    }
  }
  return null
}

/**
 * Find an active cut that covers a word (by midpoint or majority overlap).
 */
export function findCutForWord(
  word: { startSec: number; endSec: number; sourceId?: string },
  cuts: CutSegment[],
): CutSegment | null {
  const wordMid = (word.startSec + word.endSec) / 2
  const wordDur = Math.max(0.001, word.endSec - word.startSec)
  const wordSourceId = word.sourceId ?? 'src-1'

  for (const cut of cuts) {
    if (cut.status !== 'active' || !cut.enabled) continue
    if (word.sourceId && cut.sourceId && cut.sourceId !== wordSourceId) {
      continue
    }
    if (wordMid >= cut.start && wordMid <= cut.end) {
      return cut
    }
    const overlap =
      Math.min(word.endSec, cut.end) - Math.max(word.startSec, cut.start)
    if (overlap > wordDur * 0.5) {
      return cut
    }
  }
  return null
}

export interface ResolvedVideo1Clip {
  clip: VideoClip
  sourceId: string
  videoSrc: string
  cropOffsetX: number
  sourceStartSec: number
  sourceEndSec: number
  fullStartSec: number
  fullEndSec: number
  durationSec: number
}

/**
 * Resolve Video 1 clips in orderIndex order, falling back to a single primary clip
 * if project.videoClips has no video1 entries.
 */
export function getVideo1Clips(project: Project): ResolvedVideo1Clip[] {
  const rawClips = project.videoClips
    .filter((c) => c.track === 'video1')
    .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))

  const fallbackSource =
    project.sources.find((s) => s.id === 'src-1') ??
    project.sources.find((s) => s.kind === 'video')

  const clipsToResolve: VideoClip[] =
    rawClips.length > 0
      ? rawClips
      : [
          {
            id: 'clip-1',
            sourceId: fallbackSource?.id ?? 'src-1',
            track: 'video1',
            sourceStartSec: 0,
            sourceEndSec:
              fallbackSource?.durationSec && fallbackSource.durationSec > 0
                ? fallbackSource.durationSec
                : project.sourceVideo.durationSec,
            orderIndex: 0,
            muteAudio: false,
            zoomPreset: 'none',
          },
        ]

  const resolved: ResolvedVideo1Clip[] = []
  let fullCursor = 0

  for (const clip of clipsToResolve) {
    const source = project.sources.find((s) => s.id === clip.sourceId)
    const maxDuration =
      source && source.durationSec > 0
        ? source.durationSec
        : clip.sourceId === 'src-1'
          ? project.sourceVideo.durationSec
          : clip.sourceEndSec

    const rawStart = Math.max(0, clip.sourceStartSec)
    const rawEnd =
      clip.sourceEndSec > 0
        ? clip.sourceEndSec
        : maxDuration > 0
          ? maxDuration
          : 0
    const boundedEnd =
      maxDuration > 0 ? Math.min(maxDuration, rawEnd) : rawEnd
    const sourceStartSec = roundMs(Math.min(rawStart, boundedEnd))
    const sourceEndSec = roundMs(Math.max(sourceStartSec, boundedEnd))
    const durationSec = roundMs(Math.max(0, sourceEndSec - sourceStartSec))

    const videoSrc =
      source || clip.sourceId !== 'src-1'
        ? `/api/projects/${project.id}/media/${clip.sourceId}`
        : `/api/projects/${project.id}/video`

    const cropOffsetX =
      source?.cropOffsetX ?? project.sourceVideo.cropOffsetX ?? 0

    resolved.push({
      clip,
      sourceId: clip.sourceId,
      videoSrc,
      cropOffsetX,
      sourceStartSec,
      sourceEndSec,
      fullStartSec: roundMs(fullCursor),
      fullEndSec: roundMs(fullCursor + durationSec),
      durationSec,
    })

    fullCursor += durationSec
  }

  return resolved
}

/**
 * Build a unified timeline across all sequential Video 1 clips.
 */
export function buildUnifiedTimeline(
  project: Project,
  previewMode: PreviewMode,
): BuiltTimeline {
  const resolvedClips = getVideo1Clips(project)
  if (resolvedClips.length === 0) {
    return {
      previewMode,
      segments: [],
      activeCuts: [],
      unifiedCuts: [],
      totalDurationSec: 0,
      sourceDurationSec: 0,
    }
  }

  const totalFullDuration = roundMs(
    resolvedClips.reduce((acc, item) => acc + item.durationSec, 0),
  )

  const unifiedCuts: CutSegment[] = []
  const unifiedActiveCuts: CutSegment[] = []

  for (const item of resolvedClips) {
    const matchingCuts = project.cuts.filter((cut) => {
      const cutSourceId = cut.sourceId ?? 'src-1'
      return cutSourceId === item.sourceId
    })

    for (const cut of matchingCuts) {
      const clampedStart = Math.max(item.sourceStartSec, cut.start)
      const clampedEnd = Math.min(item.sourceEndSec, cut.end)
      if (clampedEnd <= clampedStart) continue

      const mappedCut: CutSegment = {
        ...cut,
        sourceId: item.sourceId,
        start: roundMs(item.fullStartSec + (clampedStart - item.sourceStartSec)),
        end: roundMs(item.fullStartSec + (clampedEnd - item.sourceStartSec)),
      }
      unifiedCuts.push(mappedCut)
      if (cut.status === 'active' && cut.enabled) {
        unifiedActiveCuts.push(mappedCut)
      }
    }
  }

  unifiedCuts.sort((a, b) => a.start - b.start || a.end - b.end)
  unifiedActiveCuts.sort((a, b) => a.start - b.start || a.end - b.end)

  if (previewMode === 'full') {
    const segments: TimelineSegment[] = []
    for (const item of resolvedClips) {
      if (item.durationSec < 0.02) continue
      segments.push({
        id: `full-${item.clip.id}`,
        clipId: item.clip.id,
        sourceId: item.sourceId,
        videoSrc: item.videoSrc,
        cropOffsetX: item.cropOffsetX,
        zoomPreset: item.clip.zoomPreset,
        ...(item.clip.cutSfxAssetId
          ? { cutSfxAssetId: item.clip.cutSfxAssetId }
          : {}),
        sourceStartSec: item.sourceStartSec,
        sourceEndSec: item.sourceEndSec,
        timelineStartSec: item.fullStartSec,
        timelineEndSec: item.fullEndSec,
        durationSec: item.durationSec,
      })
    }

    return {
      previewMode,
      segments,
      activeCuts: unifiedActiveCuts,
      unifiedCuts,
      totalDurationSec: totalFullDuration,
      sourceDurationSec: totalFullDuration,
    }
  }

  // 'edited' mode: subtract active cuts for each Video 1 clip sequentially
  const segments: TimelineSegment[] = []
  let editedCursor = 0

  for (const item of resolvedClips) {
    if (item.durationSec < 0.02) continue

    const clipActiveCuts = project.cuts
      .filter((cut) => {
        if (cut.status !== 'active' || !cut.enabled) return false
        const cutSourceId = cut.sourceId ?? 'src-1'
        return cutSourceId === item.sourceId
      })
      .map((cut) => ({
        start: Math.max(item.sourceStartSec, cut.start),
        end: Math.min(item.sourceEndSec, cut.end),
        zoomPreset: cut.zoomPreset,
        cutSfxAssetId: cut.cutSfxAssetId,
      }))
      .filter((cut) => cut.end > cut.start)
      .sort((a, b) => a.start - b.start || a.end - b.end)

    const mergedCuts: Array<{
      start: number
      end: number
      zoomPreset?: CutZoomPreset
      cutSfxAssetId?: string
    }> = []
    for (const cut of clipActiveCuts) {
      const prev = mergedCuts[mergedCuts.length - 1]
      if (prev && cut.start <= prev.end + 1e-4) {
        prev.end = Math.max(prev.end, cut.end)
        if (cut.zoomPreset && cut.zoomPreset !== 'none') {
          prev.zoomPreset = cut.zoomPreset
        }
        if (cut.cutSfxAssetId) {
          prev.cutSfxAssetId = cut.cutSfxAssetId
        }
      } else {
        mergedCuts.push({
          start: cut.start,
          end: cut.end,
          zoomPreset: cut.zoomPreset,
          cutSfxAssetId: cut.cutSfxAssetId,
        })
      }
    }

    const keptIntervals: Array<{
      start: number
      end: number
      zoomPreset?: CutZoomPreset
      cutSfxAssetId?: string
    }> = []
    let sourceCursor = item.sourceStartSec
    let pendingZoomPreset: CutZoomPreset | undefined
    let pendingCutSfxAssetId: string | undefined

    for (const cut of mergedCuts) {
      if (cut.start > sourceCursor) {
        keptIntervals.push({
          start: sourceCursor,
          end: cut.start,
          zoomPreset: pendingZoomPreset,
          cutSfxAssetId: pendingCutSfxAssetId,
        })
        pendingZoomPreset = undefined
        pendingCutSfxAssetId = undefined
      }
      sourceCursor = Math.max(sourceCursor, cut.end)
      if (cut.zoomPreset && cut.zoomPreset !== 'none') {
        pendingZoomPreset = cut.zoomPreset
      }
      if (cut.cutSfxAssetId) {
        pendingCutSfxAssetId = cut.cutSfxAssetId
      }
    }

    if (sourceCursor < item.sourceEndSec) {
      keptIntervals.push({
        start: sourceCursor,
        end: item.sourceEndSec,
        zoomPreset: pendingZoomPreset,
        cutSfxAssetId: pendingCutSfxAssetId,
      })
    }

    for (let i = 0; i < keptIntervals.length; i++) {
      const interval = keptIntervals[i]
      const segDuration = interval.end - interval.start
      if (segDuration < 0.02) continue

      const clipZoom =
        item.clip.zoomPreset && item.clip.zoomPreset !== 'none'
          ? item.clip.zoomPreset
          : undefined
      const effectiveZoomPreset = clipZoom ?? interval.zoomPreset ?? 'none'
      const effectiveCutSfx = item.clip.cutSfxAssetId ?? interval.cutSfxAssetId

      const timelineStartSec = roundMs(editedCursor)
      const timelineEndSec = roundMs(editedCursor + segDuration)
      segments.push({
        id: `seg-${item.clip.id}-${i}-${Math.round(interval.start * 1000)}`,
        clipId: item.clip.id,
        sourceId: item.sourceId,
        videoSrc: item.videoSrc,
        cropOffsetX: item.cropOffsetX,
        zoomPreset: effectiveZoomPreset,
        ...(effectiveCutSfx ? { cutSfxAssetId: effectiveCutSfx } : {}),
        sourceStartSec: roundMs(interval.start),
        sourceEndSec: roundMs(interval.end),
        timelineStartSec,
        timelineEndSec,
        durationSec: roundMs(segDuration),
      })
      editedCursor += segDuration
    }
  }

  return {
    previewMode,
    segments,
    activeCuts: unifiedActiveCuts,
    unifiedCuts,
    totalDurationSec: roundMs(editedCursor),
    sourceDurationSec: totalFullDuration,
  }
}

export interface UnifiedWordPosition {
  word: WordTimestamp
  clipId: string
  sourceId: string
  unifiedFullStartSec: number
  unifiedFullEndSec: number
  timelineStartSec: number | null
  timelineEndSec: number | null
}

/**
 * Find the unified full-timeline coordinates for a word within Video 1 clips.
 */
export function getUnifiedWordSourceTime(
  word: WordTimestamp,
  video1Clips: ResolvedVideo1Clip[],
): {
  unifiedFullStartSec: number
  unifiedFullEndSec: number
  clip: ResolvedVideo1Clip
} | null {
  const wordSourceId = word.sourceId ?? 'src-1'
  const wordMid = (word.startSec + word.endSec) / 2

  const clip = video1Clips.find(
    (c) =>
      c.sourceId === wordSourceId &&
      wordMid >= c.sourceStartSec - 0.05 &&
      wordMid <= c.sourceEndSec + 0.05,
  )
  if (!clip) return null

  const clampedStart = Math.max(
    clip.sourceStartSec,
    Math.min(clip.sourceEndSec, word.startSec),
  )
  const clampedEnd = Math.max(
    clampedStart,
    Math.min(clip.sourceEndSec, word.endSec),
  )

  return {
    unifiedFullStartSec: roundMs(
      clip.fullStartSec + (clampedStart - clip.sourceStartSec),
    ),
    unifiedFullEndSec: roundMs(
      clip.fullStartSec + (clampedEnd - clip.sourceStartSec),
    ),
    clip,
  }
}

/**
 * Map all Video 1 words in clip order onto the unified timeline.
 */
export function mapWordsToUnifiedTimeline(
  project: Project,
  segments: TimelineSegment[],
  previewMode: PreviewMode,
): UnifiedWordPosition[] {
  const video1Clips = getVideo1Clips(project)
  const result: UnifiedWordPosition[] = []

  for (const clip of video1Clips) {
    const clipWords = project.words
      .filter((w) => {
        const wordSourceId = w.sourceId ?? 'src-1'
        if (wordSourceId !== clip.sourceId) return false
        const mid = (w.startSec + w.endSec) / 2
        return mid >= clip.sourceStartSec - 0.05 && mid <= clip.sourceEndSec + 0.05
      })
      .sort((a, b) => a.startSec - b.startSec)

    for (const word of clipWords) {
      const clampedStart = Math.max(
        clip.sourceStartSec,
        Math.min(clip.sourceEndSec, word.startSec),
      )
      const clampedEnd = Math.max(
        clampedStart,
        Math.min(clip.sourceEndSec, word.endSec),
      )
      const unifiedFullStartSec = roundMs(
        clip.fullStartSec + (clampedStart - clip.sourceStartSec),
      )
      const unifiedFullEndSec = roundMs(
        clip.fullStartSec + (clampedEnd - clip.sourceStartSec),
      )

      if (previewMode === 'full') {
        result.push({
          word,
          clipId: clip.clip.id,
          sourceId: clip.sourceId,
          unifiedFullStartSec,
          unifiedFullEndSec,
          timelineStartSec: unifiedFullStartSec,
          timelineEndSec: unifiedFullEndSec,
        })
      } else {
        const wordMid = (word.startSec + word.endSec) / 2
        const seg = segments.find(
          (s) =>
            (!s.clipId || s.clipId === clip.clip.id) &&
            (!s.sourceId || s.sourceId === clip.sourceId) &&
            wordMid >= s.sourceStartSec - 0.001 &&
            wordMid <= s.sourceEndSec + 0.001,
        )
        result.push({
          word,
          clipId: clip.clip.id,
          sourceId: clip.sourceId,
          unifiedFullStartSec,
          unifiedFullEndSec,
          timelineStartSec: seg
            ? roundMs(seg.timelineStartSec + (clampedStart - seg.sourceStartSec))
            : null,
          timelineEndSec: seg
            ? roundMs(seg.timelineStartSec + (clampedEnd - seg.sourceStartSec))
            : null,
        })
      }
    }
  }

  return result
}

/**
 * Convert a playback timeline timestamp to source timestamp + sourceId + unified full position.
 */
export function timelineToUnifiedPosition(
  timelineSec: number,
  segments: TimelineSegment[],
  video1Clips: ResolvedVideo1Clip[],
): {
  sourceSec: number
  sourceId: string
  clipId: string
  unifiedFullSec: number
} {
  if (segments.length === 0) {
    return {
      sourceSec: 0,
      sourceId: video1Clips[0]?.sourceId ?? 'src-1',
      clipId: video1Clips[0]?.clip.id ?? 'clip-1',
      unifiedFullSec: 0,
    }
  }

  let matchedSeg = segments[segments.length - 1]
  let sourceSec = matchedSeg.sourceEndSec

  if (timelineSec <= segments[0].timelineStartSec) {
    matchedSeg = segments[0]
    sourceSec = matchedSeg.sourceStartSec
  } else {
    for (const seg of segments) {
      if (
        timelineSec >= seg.timelineStartSec &&
        timelineSec <= seg.timelineEndSec
      ) {
        matchedSeg = seg
        sourceSec = roundMs(
          seg.sourceStartSec + (timelineSec - seg.timelineStartSec),
        )
        break
      }
    }
  }

  const clip =
    video1Clips.find((c) => c.clip.id === matchedSeg.clipId) ??
    video1Clips.find((c) => c.sourceId === matchedSeg.sourceId) ??
    video1Clips[0]

  const unifiedFullSec = clip
    ? roundMs(clip.fullStartSec + (sourceSec - clip.sourceStartSec))
    : sourceSec

  return {
    sourceSec,
    sourceId: matchedSeg.sourceId ?? clip?.sourceId ?? 'src-1',
    clipId: matchedSeg.clipId ?? clip?.clip.id ?? 'clip-1',
    unifiedFullSec,
  }
}
