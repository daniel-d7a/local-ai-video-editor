import { useMemo, useRef, useState } from 'react'
import {
  Anchor,
  Captions,
  Film,
  Layers,
  Magnet,
  Music,
  Scissors,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  findNearestWordAnchor,
  resolveAnchoredTime,
  snapToTargets,
} from '~/lib/anchoring'
import { buildCaptionChunks } from '~/lib/captions'
import {
  type BuiltTimeline,
  type PreviewMode,
  getVideo1Clips,
  sourceToTimelineSec,
} from '~/lib/cuts'
import type {
  AudioTrackItem,
  CutSegment,
  Project,
  VideoClip,
  VisualOverlayItem,
} from '~/lib/schema'
import { cn, formatDuration } from '~/lib/utils'

export type SelectedTrackItem =
  | { track: 'video2'; id: string }
  | { track: 'visual'; id: string }
  | { track: 'audio'; id: string }
  | null

interface FourTrackTimelineProps {
  project: Project
  timeline: BuiltTimeline
  editedTimeline: BuiltTimeline
  previewMode: PreviewMode
  currentTimeSec: number
  onSeekTimelineSec: (timelineSec: number) => void
  onToggleCut: (cutId: string) => void
  onDeleteManualCut?: (cutId: string) => void
  onUpdateVideoClips: (videoClips: VideoClip[]) => void
  onUpdateVisualOverlays: (visualOverlays: VisualOverlayItem[]) => void
  onUpdateAudioClips: (audioClips: AudioTrackItem[]) => void
  selectedTrackItem: SelectedTrackItem
  onSelectTrackItem: (item: SelectedTrackItem) => void
}

type DragMode = 'move' | 'trim-left' | 'trim-right'

interface ActiveDrag {
  track: 'video2' | 'visual' | 'audio'
  id: string
  mode: DragMode
  initialClientX: number
  initialStartSec: number
  initialDurationSec: number
  canvasWidthPx: number
  previewStartSec: number
  previewDurationSec: number
}

const LABEL_COL_WIDTH_PX = 148
const MIN_ITEM_DURATION_SEC = 0.1
const ZOOM_STEPS = [1, 1.5, 2, 3, 4, 6, 8]

function roundMs(sec: number): number {
  return Math.round(sec * 1000) / 1000
}

function getCutColorClasses(cut: CutSegment, isActive: boolean) {
  if (!isActive) {
    return 'bg-zinc-800/45 border border-dashed border-zinc-600/60 opacity-55'
  }
  switch (cut.reason) {
    case 'silence':
      return 'bg-amber-400/60 border-x border-amber-300/70'
    case 'retake':
      return 'bg-rose-500/65 border-x border-rose-400/75'
    case 'manual':
    case 'transcript':
    default:
      return 'bg-zinc-400/60 border-x border-zinc-300/70'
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

function getOverlayBadgeText(overlay: VisualOverlayItem): string {
  if (overlay.kind === 'diagram') {
    return `Diagram: ${overlay.diagram?.template ?? 'template'}`
  }
  if (overlay.kind === 'image') {
    return 'Image Overlay'
  }
  return overlay.placeholder?.prompt
    ? `Placeholder: ${overlay.placeholder.prompt}`
    : 'AI Placeholder'
}

export function FourTrackTimeline({
  project,
  timeline,
  editedTimeline,
  previewMode,
  currentTimeSec,
  onSeekTimelineSec,
  onToggleCut,
  onDeleteManualCut,
  onUpdateVideoClips,
  onUpdateVisualOverlays,
  onUpdateAudioClips,
  selectedTrackItem,
  onSelectTrackItem,
}: FourTrackTimelineProps) {
  const [zoom, setZoom] = useState(1)
  const [snapEnabled, setSnapEnabled] = useState(true)
  const [isScrubbing, setIsScrubbing] = useState(false)
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null)
  const canvasRef = useRef<HTMLDivElement>(null)

  const totalDurationSec = Math.max(0.1, timeline.totalDurationSec)
  const savedSec = Math.max(
    0,
    timeline.sourceDurationSec - editedTimeline.totalDurationSec,
  )
  const allCuts = timeline.unifiedCuts ?? project.cuts
  const activeCuts = allCuts.filter((c) => c.status === 'active' && c.enabled)

  const video1Clips = useMemo(() => getVideo1Clips(project), [project])
  const video2Clips = useMemo(
    () => project.videoClips.filter((c) => c.track === 'video2'),
    [project.videoClips],
  )

  const captionChunks = useMemo(
    () =>
      buildCaptionChunks(
        project.words,
        project.captions.wordsPerChunk,
        timeline.segments,
      ),
    [project.words, project.captions.wordsPerChunk, timeline.segments],
  )

  // Snap targets: playhead, timeline bounds, and segment/cut boundaries
  const snapTargets = useMemo(() => {
    const targets = new Set<number>([0, totalDurationSec, currentTimeSec])
    for (const seg of timeline.segments) {
      targets.add(seg.timelineStartSec)
      targets.add(seg.timelineEndSec)
    }
    return Array.from(targets)
  }, [totalDurationSec, currentTimeSec, timeline.segments])

  // Resolve Video 2 + Visual Overlays + Audio Clips against editedSegments
  const resolvedVideo2 = useMemo(
    () =>
      video2Clips.map((clip) => {
        const dur = Math.max(
          MIN_ITEM_DURATION_SEC,
          clip.sourceEndSec - clip.sourceStartSec,
        )
        const resolved = resolveAnchoredTime(
          {
            anchorWordId: clip.anchorWordId,
            anchorOffsetSec: clip.anchorOffsetSec,
            timelineStartSec: clip.timelineStartSec ?? 0,
            durationSec: dur,
          },
          project.words,
          editedTimeline.segments,
          totalDurationSec,
        )
        const source = project.sources.find((s) => s.id === clip.sourceId)
        return {
          clip,
          label: source?.label ?? clip.sourceId,
          durationSec: dur,
          resolved,
        }
      }),
    [
      video2Clips,
      project.words,
      project.sources,
      editedTimeline.segments,
      totalDurationSec,
    ],
  )

  const resolvedVisuals = useMemo(
    () =>
      project.visualOverlays.map((overlay) => ({
        overlay,
        label: getOverlayBadgeText(overlay),
        resolved: resolveAnchoredTime(
          overlay,
          project.words,
          editedTimeline.segments,
          totalDurationSec,
        ),
      })),
    [
      project.visualOverlays,
      project.words,
      editedTimeline.segments,
      totalDurationSec,
    ],
  )

  const resolvedAudio = useMemo(
    () =>
      project.audioClips.map((audio) => {
        const dur = Math.max(MIN_ITEM_DURATION_SEC, audio.durationSec)
        return {
          audio,
          durationSec: dur,
          resolved: resolveAnchoredTime(
            { ...audio, durationSec: dur },
            project.words,
            editedTimeline.segments,
            totalDurationSec,
          ),
        }
      }),
    [
      project.audioClips,
      project.words,
      editedTimeline.segments,
      totalDurationSec,
    ],
  )

  // Ruler tick marks
  const rulerTicks = useMemo(() => {
    const targetTicks = Math.max(4, Math.round(8 * zoom))
    const rawStep = totalDurationSec / targetTicks
    const niceSteps = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60]
    const step =
      niceSteps.find((s) => s >= rawStep) ?? Math.ceil(rawStep / 10) * 10
    const ticks: number[] = []
    for (let t = 0; t <= totalDurationSec + 1e-4; t += step) {
      ticks.push(roundMs(t))
    }
    return ticks
  }, [totalDurationSec, zoom])

  const playheadPct = Math.max(
    0,
    Math.min(100, (currentTimeSec / totalDurationSec) * 100),
  )

  function seekFromClientX(clientX: number) {
    const el = canvasRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const ratio = Math.max(
      0,
      Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)),
    )
    onSeekTimelineSec(roundMs(ratio * totalDurationSec))
  }

  function startItemDrag(
    e: React.PointerEvent,
    track: 'video2' | 'visual' | 'audio',
    id: string,
    mode: DragMode,
    startSec: number,
    durationSec: number,
  ) {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    onSelectTrackItem({ track, id })
    const canvasWidthPx = canvasRef.current?.getBoundingClientRect().width ?? 800
    setActiveDrag({
      track,
      id,
      mode,
      initialClientX: e.clientX,
      initialStartSec: startSec,
      initialDurationSec: durationSec,
      canvasWidthPx: Math.max(1, canvasWidthPx),
      previewStartSec: startSec,
      previewDurationSec: durationSec,
    })
  }

  function updateItemDrag(e: React.PointerEvent) {
    if (!activeDrag) return
    const deltaPx = e.clientX - activeDrag.initialClientX
    const deltaSec = (deltaPx / activeDrag.canvasWidthPx) * totalDurationSec
    const snapThresholdSec = Math.max(
      0.04,
      (10 / activeDrag.canvasWidthPx) * totalDurationSec,
    )

    let nextStart = activeDrag.initialStartSec
    let nextDuration = activeDrag.initialDurationSec
    const initialEnd = activeDrag.initialStartSec + activeDrag.initialDurationSec

    if (activeDrag.mode === 'move') {
      let rawStart = Math.max(
        0,
        Math.min(
          Math.max(0, totalDurationSec - activeDrag.initialDurationSec),
          activeDrag.initialStartSec + deltaSec,
        ),
      )
      if (snapEnabled) {
        const startSnap = snapToTargets(rawStart, snapTargets, snapThresholdSec)
        const endSnap = snapToTargets(
          rawStart + activeDrag.initialDurationSec,
          snapTargets,
          snapThresholdSec,
        )
        if (startSnap.snapped) {
          rawStart = startSnap.snappedSec
        } else if (endSnap.snapped) {
          rawStart = Math.max(
            0,
            endSnap.snappedSec - activeDrag.initialDurationSec,
          )
        }
      }
      nextStart = roundMs(rawStart)
    } else if (activeDrag.mode === 'trim-left') {
      let rawStart = Math.max(
        0,
        Math.min(
          initialEnd - MIN_ITEM_DURATION_SEC,
          activeDrag.initialStartSec + deltaSec,
        ),
      )
      if (snapEnabled) {
        const snapped = snapToTargets(rawStart, snapTargets, snapThresholdSec)
        if (snapped.snapped && snapped.snappedSec <= initialEnd - MIN_ITEM_DURATION_SEC) {
          rawStart = snapped.snappedSec
        }
      }
      nextStart = roundMs(rawStart)
      nextDuration = roundMs(Math.max(MIN_ITEM_DURATION_SEC, initialEnd - nextStart))
    } else if (activeDrag.mode === 'trim-right') {
      let rawEnd = Math.max(
        activeDrag.initialStartSec + MIN_ITEM_DURATION_SEC,
        Math.min(totalDurationSec, initialEnd + deltaSec),
      )
      if (snapEnabled) {
        const snapped = snapToTargets(rawEnd, snapTargets, snapThresholdSec)
        if (
          snapped.snapped &&
          snapped.snappedSec >= activeDrag.initialStartSec + MIN_ITEM_DURATION_SEC
        ) {
          rawEnd = snapped.snappedSec
        }
      }
      nextDuration = roundMs(
        Math.max(MIN_ITEM_DURATION_SEC, rawEnd - activeDrag.initialStartSec),
      )
    }

    setActiveDrag((prev) =>
      prev
        ? {
            ...prev,
            previewStartSec: nextStart,
            previewDurationSec: nextDuration,
          }
        : null,
    )
  }

  function finishItemDrag(e: React.PointerEvent) {
    if (!activeDrag) return
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    const {
      track,
      id,
      mode,
      initialStartSec,
      initialDurationSec,
      previewStartSec,
      previewDurationSec,
    } = activeDrag
    setActiveDrag(null)

    const moved =
      Math.abs(previewStartSec - initialStartSec) > 0.005 ||
      Math.abs(previewDurationSec - initialDurationSec) > 0.005
    if (!moved) return

    if (track === 'video2') {
      onUpdateVideoClips(
        project.videoClips.map((clip) => {
          if (clip.id !== id) return clip
          if (mode === 'trim-right') {
            return {
              ...clip,
              sourceEndSec: roundMs(clip.sourceStartSec + previewDurationSec),
            }
          }
          return {
            ...clip,
            anchorWordId: undefined,
            anchorOffsetSec: undefined,
            timelineStartSec: previewStartSec,
            sourceEndSec: roundMs(clip.sourceStartSec + previewDurationSec),
          }
        }),
      )
    } else if (track === 'visual') {
      onUpdateVisualOverlays(
        project.visualOverlays.map((ov) => {
          if (ov.id !== id) return ov
          if (mode === 'trim-right') {
            return { ...ov, durationSec: previewDurationSec }
          }
          return {
            ...ov,
            anchorWordId: undefined,
            anchorOffsetSec: undefined,
            timelineStartSec: previewStartSec,
            durationSec: previewDurationSec,
          }
        }),
      )
    } else if (track === 'audio') {
      onUpdateAudioClips(
        project.audioClips.map((au) => {
          if (au.id !== id) return au
          if (mode === 'trim-right') {
            return { ...au, durationSec: previewDurationSec }
          }
          return {
            ...au,
            anchorWordId: undefined,
            anchorOffsetSec: undefined,
            timelineStartSec: previewStartSec,
            durationSec: previewDurationSec,
          }
        }),
      )
    }
  }

  function handleDeleteSelected() {
    if (!selectedTrackItem) return
    if (selectedTrackItem.track === 'video2') {
      onUpdateVideoClips(
        project.videoClips.filter((c) => c.id !== selectedTrackItem.id),
      )
    } else if (selectedTrackItem.track === 'visual') {
      onUpdateVisualOverlays(
        project.visualOverlays.filter((v) => v.id !== selectedTrackItem.id),
      )
    } else if (selectedTrackItem.track === 'audio') {
      onUpdateAudioClips(
        project.audioClips.filter((a) => a.id !== selectedTrackItem.id),
      )
    }
    onSelectTrackItem(null)
  }

  function handleSplitAtPlayhead() {
    // 1. If an overlay, video2 clip, or audio clip is selected and playhead is inside it, split it
    if (selectedTrackItem) {
      if (selectedTrackItem.track === 'visual') {
        const entry = resolvedVisuals.find(
          (v) => v.overlay.id === selectedTrackItem.id,
        )
        if (
          entry &&
          currentTimeSec > entry.resolved.startSec + 0.05 &&
          currentTimeSec < entry.resolved.endSec - 0.05
        ) {
          const leftDur = roundMs(currentTimeSec - entry.resolved.startSec)
          const rightDur = roundMs(entry.resolved.endSec - currentTimeSec)
          const clone: VisualOverlayItem = {
            ...entry.overlay,
            id: `ov-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            anchorWordId: undefined,
            anchorOffsetSec: undefined,
            timelineStartSec: roundMs(currentTimeSec),
            durationSec: rightDur,
          }
          onUpdateVisualOverlays(
            project.visualOverlays.flatMap((ov) =>
              ov.id === entry.overlay.id
                ? [{ ...ov, durationSec: leftDur }, clone]
                : [ov],
            ),
          )
          return
        }
      } else if (selectedTrackItem.track === 'audio') {
        const entry = resolvedAudio.find(
          (a) => a.audio.id === selectedTrackItem.id,
        )
        if (
          entry &&
          currentTimeSec > entry.resolved.startSec + 0.05 &&
          currentTimeSec < entry.resolved.endSec - 0.05
        ) {
          const leftDur = roundMs(currentTimeSec - entry.resolved.startSec)
          const rightDur = roundMs(entry.resolved.endSec - currentTimeSec)
          const clone: AudioTrackItem = {
            ...entry.audio,
            id: `au-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            anchorWordId: undefined,
            anchorOffsetSec: undefined,
            timelineStartSec: roundMs(currentTimeSec),
            durationSec: rightDur,
          }
          onUpdateAudioClips(
            project.audioClips.flatMap((au) =>
              au.id === entry.audio.id
                ? [{ ...au, durationSec: leftDur }, clone]
                : [au],
            ),
          )
          return
        }
      } else if (selectedTrackItem.track === 'video2') {
        const entry = resolvedVideo2.find(
          (v) => v.clip.id === selectedTrackItem.id,
        )
        if (
          entry &&
          currentTimeSec > entry.resolved.startSec + 0.05 &&
          currentTimeSec < entry.resolved.endSec - 0.05
        ) {
          const leftDur = roundMs(currentTimeSec - entry.resolved.startSec)
          const splitSource = roundMs(entry.clip.sourceStartSec + leftDur)
          const clone: VideoClip = {
            ...entry.clip,
            id: `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            sourceStartSec: splitSource,
            anchorWordId: undefined,
            anchorOffsetSec: undefined,
            timelineStartSec: roundMs(currentTimeSec),
          }
          onUpdateVideoClips(
            project.videoClips.flatMap((c) =>
              c.id === entry.clip.id
                ? [{ ...c, sourceEndSec: splitSource }, clone]
                : [c],
            ),
          )
          return
        }
      }
    }

    // 2. Otherwise split the Video 1 clip under the playhead
    const seg = timeline.segments.find(
      (s) =>
        currentTimeSec > s.timelineStartSec + 0.05 &&
        currentTimeSec < s.timelineEndSec - 0.05,
    )
    if (!seg) return

    const splitSourceSec = roundMs(
      seg.sourceStartSec + (currentTimeSec - seg.timelineStartSec),
    )
    const baseVideo1 = video1Clips.map((item) => item.clip)
    const targetClip =
      baseVideo1.find((c) => c.id === seg.clipId) ?? baseVideo1[0]
    if (!targetClip) return
    if (
      splitSourceSec <= targetClip.sourceStartSec + 0.05 ||
      splitSourceSec >= targetClip.sourceEndSec - 0.05
    ) {
      return
    }

    const otherClips = project.videoClips.filter((c) => c.track !== 'video1')
    const splitVideo1 = baseVideo1
      .flatMap((c) => {
        if (c.id !== targetClip.id) return [c]
        const left: VideoClip = { ...c, sourceEndSec: splitSourceSec }
        const right: VideoClip = {
          ...c,
          id: `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          sourceStartSec: splitSourceSec,
        }
        return [left, right]
      })
      .map((c, idx) => ({ ...c, orderIndex: idx }))

    onUpdateVideoClips([...splitVideo1, ...otherClips])
  }

  // Selected item details for status bar
  const selectedInfo = useMemo(() => {
    if (!selectedTrackItem) return null
    if (selectedTrackItem.track === 'video2') {
      const entry = resolvedVideo2.find(
        (v) => v.clip.id === selectedTrackItem.id,
      )
      if (!entry) return null
      const word = entry.clip.anchorWordId
        ? project.words.find((w) => w.id === entry.clip.anchorWordId)
        : undefined
      return {
        title: `Video 2 · ${entry.label}`,
        startSec: entry.resolved.startSec,
        endSec: entry.resolved.endSec,
        anchored: entry.resolved.anchored,
        wordMissing: entry.resolved.wordMissing,
        wordText: word?.displayText,
        offsetSec: entry.clip.anchorOffsetSec ?? 0,
      }
    }
    if (selectedTrackItem.track === 'visual') {
      const entry = resolvedVisuals.find(
        (v) => v.overlay.id === selectedTrackItem.id,
      )
      if (!entry) return null
      const word = entry.overlay.anchorWordId
        ? project.words.find((w) => w.id === entry.overlay.anchorWordId)
        : undefined
      return {
        title: entry.label,
        startSec: entry.resolved.startSec,
        endSec: entry.resolved.endSec,
        anchored: entry.resolved.anchored,
        wordMissing: entry.resolved.wordMissing,
        wordText: word?.displayText,
        offsetSec: entry.overlay.anchorOffsetSec ?? 0,
      }
    }
    const entry = resolvedAudio.find((a) => a.audio.id === selectedTrackItem.id)
    if (!entry) return null
    const word = entry.audio.anchorWordId
      ? project.words.find((w) => w.id === entry.audio.anchorWordId)
      : undefined
    return {
      title: `Audio · ${entry.audio.label}`,
      startSec: entry.resolved.startSec,
      endSec: entry.resolved.endSec,
      anchored: entry.resolved.anchored,
      wordMissing: entry.resolved.wordMissing,
      wordText: word?.displayText,
      offsetSec: entry.audio.anchorOffsetSec ?? 0,
    }
  }, [
    selectedTrackItem,
    resolvedVideo2,
    resolvedVisuals,
    resolvedAudio,
    project.words,
  ])

  function handleReanchorSelected() {
    if (!selectedTrackItem || !selectedInfo) return
    const anchor = findNearestWordAnchor(
      currentTimeSec,
      selectedInfo.startSec,
      project.words,
      editedTimeline.segments,
    )
    if (!anchor) return

    if (selectedTrackItem.track === 'video2') {
      onUpdateVideoClips(
        project.videoClips.map((c) =>
          c.id === selectedTrackItem.id
            ? {
                ...c,
                anchorWordId: anchor.anchorWordId,
                anchorOffsetSec: anchor.anchorOffsetSec,
                timelineStartSec: selectedInfo.startSec,
              }
            : c,
        ),
      )
    } else if (selectedTrackItem.track === 'visual') {
      onUpdateVisualOverlays(
        project.visualOverlays.map((ov) =>
          ov.id === selectedTrackItem.id
            ? {
                ...ov,
                anchorWordId: anchor.anchorWordId,
                anchorOffsetSec: anchor.anchorOffsetSec,
                timelineStartSec: selectedInfo.startSec,
              }
            : ov,
        ),
      )
    } else if (selectedTrackItem.track === 'audio') {
      onUpdateAudioClips(
        project.audioClips.map((au) =>
          au.id === selectedTrackItem.id
            ? {
                ...au,
                anchorWordId: anchor.anchorWordId,
                anchorOffsetSec: anchor.anchorOffsetSec,
                timelineStartSec: selectedInfo.startSec,
              }
            : au,
        ),
      )
    }
  }

  function stepZoom(direction: 'in' | 'out') {
    const idx = ZOOM_STEPS.findIndex((z) => z >= zoom)
    const curIdx = idx === -1 ? ZOOM_STEPS.length - 1 : idx
    const nextIdx =
      direction === 'in'
        ? Math.min(ZOOM_STEPS.length - 1, curIdx + 1)
        : Math.max(0, curIdx - 1)
    setZoom(ZOOM_STEPS[nextIdx])
  }

  // Cuts positioned onto the current timeline coordinates
  const track1Cuts = useMemo(() => {
    return allCuts.map((cut) => {
      const isActive = cut.status === 'active' && cut.enabled
      if (previewMode === 'full') {
        return {
          cut,
          isActive,
          startSec: cut.start,
          endSec: cut.end,
          isSeam: false,
        }
      }
      if (!isActive) {
        const mappedStart = sourceToTimelineSec(
          cut.start,
          timeline.segments,
          cut.sourceId,
        )
        const mappedEnd = sourceToTimelineSec(
          cut.end,
          timeline.segments,
          cut.sourceId,
        )
        return {
          cut,
          isActive,
          startSec: mappedStart,
          endSec: Math.max(mappedStart + 0.05, mappedEnd),
          isSeam: false,
        }
      }
      const seamSec = sourceToTimelineSec(
        cut.start,
        timeline.segments,
        cut.sourceId,
      )
      return {
        cut,
        isActive,
        startSec: seamSec,
        endSec: seamSec,
        isSeam: true,
      }
    })
  }, [allCuts, previewMode, timeline.segments])

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4">
      {/* Header & Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <Scissors className="h-4 w-4 text-amber-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            4-Track Timeline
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
          <span className="font-mono text-[11px] text-zinc-500">
            Playhead: {formatDuration(currentTimeSec)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSnapEnabled((prev) => !prev)}
            title="Toggle snap to playhead & cut boundaries"
            className={cn(
              'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition',
              snapEnabled
                ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
                : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200',
            )}
          >
            <Magnet className="h-3 w-3" />
            Snap
          </button>

          <button
            type="button"
            onClick={handleSplitAtPlayhead}
            title="Split Video 1 clip (or selected item) at playhead"
            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800"
          >
            <Scissors className="h-3 w-3 text-emerald-400" />
            Split at Playhead
          </button>

          <button
            type="button"
            disabled={!selectedTrackItem}
            onClick={handleDeleteSelected}
            title="Delete selected Video 2, Visual, or Audio item"
            className={cn(
              'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition',
              selectedTrackItem
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                : 'cursor-not-allowed border-zinc-800 bg-zinc-900/50 text-zinc-600',
            )}
          >
            <Trash2 className="h-3 w-3" />
            Delete Selected
          </button>

          <div className="ml-1 inline-flex items-center rounded-md border border-zinc-700 bg-zinc-900">
            <button
              type="button"
              onClick={() => stepZoom('out')}
              disabled={zoom <= 1}
              title="Zoom out"
              className="px-1.5 py-1 text-zinc-300 hover:text-white disabled:opacity-40"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-1.5 font-mono text-[11px] text-zinc-300">
              {zoom}x
            </span>
            <button
              type="button"
              onClick={() => stepZoom('in')}
              disabled={zoom >= 8}
              title="Zoom in"
              className="px-1.5 py-1 text-zinc-300 hover:text-white disabled:opacity-40"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Selected Item Status Bar */}
      {selectedInfo && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-zinc-100">
              {selectedInfo.title}
            </span>
            <span className="font-mono text-zinc-400">
              {selectedInfo.startSec.toFixed(2)}s –{' '}
              {selectedInfo.endSec.toFixed(2)}s
            </span>
            {selectedInfo.anchored ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                <Anchor className="h-2.5 w-2.5" />
                Anchored to &ldquo;{selectedInfo.wordText}&rdquo; (
                {selectedInfo.offsetSec >= 0 ? '+' : ''}
                {selectedInfo.offsetSec.toFixed(2)}s)
              </span>
            ) : selectedInfo.wordMissing ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-amber-300">
                Anchor word cut/missing · Free-placed
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-800/70 px-2 py-0.5 text-zinc-300">
                Free-placed
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleReanchorSelected}
            disabled={project.words.length === 0}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-200 transition hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-40"
          >
            <Anchor className="h-3 w-3 text-emerald-400" />
            Re-anchor to nearest word at playhead
          </button>
        </div>
      )}

      {/* 4-Track Scrollable Viewport */}
      <div className="flex overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950/70">
        {/* Sticky Track Labels Column */}
        <div
          style={{ width: `${LABEL_COL_WIDTH_PX}px` }}
          className="shrink-0 border-r border-zinc-800 bg-zinc-900/80"
        >
          <div className="flex h-6 items-center border-b border-zinc-800 px-2.5 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Time
          </div>
          <div className="flex h-11 items-center gap-1.5 border-b border-zinc-800/80 px-2.5 text-[11px] font-medium text-zinc-200">
            <Film className="h-3.5 w-3.5 text-emerald-400" />
            <span className="truncate">Video 1 / Cuts</span>
          </div>
          <div className="flex h-11 items-center gap-1.5 border-b border-zinc-800/80 px-2.5 text-[11px] font-medium text-zinc-200">
            <Layers className="h-3.5 w-3.5 text-sky-400" />
            <span className="truncate">Video 2 & Visuals</span>
          </div>
          <div className="flex h-9 items-center gap-1.5 border-b border-zinc-800/80 px-2.5 text-[11px] font-medium text-zinc-200">
            <Captions className="h-3.5 w-3.5 text-amber-300" />
            <span className="truncate">Captions</span>
          </div>
          <div className="flex h-11 items-center gap-1.5 px-2.5 text-[11px] font-medium text-zinc-200">
            <Music className="h-3.5 w-3.5 text-violet-400" />
            <span className="truncate">Audio / SFX</span>
          </div>
        </div>

        {/* Scrollable Tracks Canvas */}
        <div className="relative flex-1 overflow-x-auto">
          <div
            ref={canvasRef}
            style={{ width: `${zoom * 100}%`, minWidth: '100%' }}
            className="relative select-none"
          >
            {/* Shared Time Ruler (scrubbable) */}
            <div
              role="slider"
              aria-label="Timeline playhead ruler"
              aria-valuemin={0}
              aria-valuemax={Math.round(totalDurationSec)}
              aria-valuenow={Math.round(currentTimeSec)}
              tabIndex={0}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                setIsScrubbing(true)
                seekFromClientX(e.clientX)
              }}
              onPointerMove={(e) => {
                if (!isScrubbing) return
                seekFromClientX(e.clientX)
              }}
              onPointerUp={(e) => {
                if (isScrubbing) {
                  setIsScrubbing(false)
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId)
                  }
                }
              }}
              onPointerCancel={() => setIsScrubbing(false)}
              className="relative h-6 cursor-ew-resize border-b border-zinc-800 bg-zinc-900/60"
            >
              {rulerTicks.map((t) => {
                const leftPct = (t / totalDurationSec) * 100
                return (
                  <div
                    key={t}
                    style={{ left: `${leftPct}%` }}
                    className="pointer-events-none absolute inset-y-0 border-l border-zinc-700/70 pl-1 font-mono text-[10px] leading-6 text-zinc-500"
                  >
                    {t.toFixed(t % 1 === 0 ? 0 : 1)}s
                  </div>
                )
              })}
            </div>

            {/* Track 1: Video 1 / Cuts */}
            <div
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) {
                  seekFromClientX(e.clientX)
                }
              }}
              className="relative h-11 border-b border-zinc-800/80 bg-zinc-950/40"
            >
              {timeline.segments.map((seg) => {
                const leftPct = (seg.timelineStartSec / totalDurationSec) * 100
                const widthPct = Math.max(
                  0.4,
                  (seg.durationSec / totalDurationSec) * 100,
                )
                const srcLabel =
                  project.sources.find((s) => s.id === seg.sourceId)?.label ??
                  seg.sourceId ??
                  'Video 1'
                const zoomBadge =
                  seg.zoomPreset === '1.1x'
                    ? '1.1×'
                    : seg.zoomPreset === '1.15x'
                      ? '1.15×'
                      : null
                const hasSfx = Boolean(
                  seg.cutSfxAssetId && seg.cutSfxAssetId !== 'none',
                )
                return (
                  <div
                    key={seg.id}
                    onClick={(e) => {
                      e.stopPropagation()
                      seekFromClientX(e.clientX)
                    }}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    title={`${srcLabel}: ${seg.sourceStartSec.toFixed(2)}s–${seg.sourceEndSec.toFixed(2)}s${zoomBadge ? ` · Zoom ${zoomBadge}` : ''}${hasSfx ? ` · SFX ${seg.cutSfxAssetId}` : ''}`}
                    className="absolute inset-y-1 flex items-center justify-between gap-1 overflow-hidden rounded border border-emerald-500/40 bg-emerald-500/20 px-1.5 text-[10px] font-medium text-emerald-200"
                  >
                    <span className="truncate">{srcLabel}</span>
                    {(zoomBadge || hasSfx) && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-400/20 px-1 py-0.2 text-[9px] font-semibold text-amber-200">
                        {zoomBadge && <span>{zoomBadge}</span>}
                        {hasSfx && <span>♪</span>}
                      </span>
                    )}
                  </div>
                )
              })}

              {track1Cuts.map(({ cut, isActive, startSec, endSec, isSeam }) => {
                const leftPct = Math.max(
                  0,
                  Math.min(100, (startSec / totalDurationSec) * 100),
                )
                const widthPct = isSeam
                  ? 0
                  : Math.max(
                      0.4,
                      Math.min(
                        100 - leftPct,
                        ((endSec - startSec) / totalDurationSec) * 100,
                      ),
                    )
                const cutZoomBadge =
                  cut.zoomPreset === '1.1x'
                    ? '1.1×'
                    : cut.zoomPreset === '1.15x'
                      ? '1.15×'
                      : null
                const cutHasSfx = Boolean(
                  cut.cutSfxAssetId && cut.cutSfxAssetId !== 'none',
                )
                return (
                  <div
                    key={cut.id}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (e.detail === 2) {
                        onToggleCut(cut.id)
                      }
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      onToggleCut(cut.id)
                    }}
                    title={`${getCutLabel(cut.reason)}: ${cut.start.toFixed(2)}s–${cut.end.toFixed(2)}s (${isActive ? 'active' : 'disabled'} · double-click to toggle)${cutZoomBadge ? ` · Zoom ${cutZoomBadge}` : ''}${cutHasSfx ? ` · SFX ${cut.cutSfxAssetId}` : ''}`}
                    style={
                      isSeam
                        ? { left: `${leftPct}%`, width: '6px', marginLeft: '-3px' }
                        : { left: `${leftPct}%`, width: `${widthPct}%` }
                    }
                    className={cn(
                      'absolute inset-y-0.5 z-10 flex cursor-pointer items-center justify-center overflow-hidden rounded-sm transition-opacity',
                      getCutColorClasses(cut, isActive),
                    )}
                  >
                    {!isSeam && (cutZoomBadge || cutHasSfx) && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-zinc-950/75 px-1 text-[9px] font-semibold text-amber-200">
                        {cutZoomBadge && <span>{cutZoomBadge}</span>}
                        {cutHasSfx && <span>♪</span>}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Track 2: Video 2 & Visuals */}
            <div
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) {
                  onSelectTrackItem(null)
                }
              }}
              className="relative h-11 border-b border-zinc-800/80 bg-zinc-950/30"
            >
              {resolvedVideo2.map(({ clip, label, durationSec, resolved }) => {
                const isDraggingThis =
                  activeDrag?.track === 'video2' && activeDrag.id === clip.id
                const startSec = isDraggingThis
                  ? activeDrag.previewStartSec
                  : resolved.startSec
                const durSec = isDraggingThis
                  ? activeDrag.previewDurationSec
                  : Math.max(MIN_ITEM_DURATION_SEC, durationSec)
                const leftPct = (startSec / totalDurationSec) * 100
                const widthPct = Math.max(
                  1,
                  (durSec / totalDurationSec) * 100,
                )
                const isSelected =
                  selectedTrackItem?.track === 'video2' &&
                  selectedTrackItem.id === clip.id
                return (
                  <div
                    key={clip.id}
                    onPointerDown={(e) =>
                      startItemDrag(
                        e,
                        'video2',
                        clip.id,
                        'move',
                        resolved.startSec,
                        durationSec,
                      )
                    }
                    onPointerMove={updateItemDrag}
                    onPointerUp={finishItemDrag}
                    onPointerCancel={finishItemDrag}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className={cn(
                      'group absolute inset-y-1 flex cursor-grab items-center overflow-hidden rounded border px-2 text-[10px] font-medium active:cursor-grabbing',
                      isSelected
                        ? 'z-20 border-sky-300 bg-sky-500/35 text-white ring-1 ring-sky-300/70'
                        : 'border-sky-500/50 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30',
                    )}
                  >
                    <div
                      onPointerDown={(e) =>
                        startItemDrag(
                          e,
                          'video2',
                          clip.id,
                          'trim-left',
                          resolved.startSec,
                          durationSec,
                        )
                      }
                      className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-sky-300/0 group-hover:bg-sky-300/60"
                    />
                    {resolved.anchored && (
                      <Anchor className="mr-1 h-2.5 w-2.5 shrink-0 text-emerald-300" />
                    )}
                    <span className="truncate">V2: {label}</span>
                    <div
                      onPointerDown={(e) =>
                        startItemDrag(
                          e,
                          'video2',
                          clip.id,
                          'trim-right',
                          resolved.startSec,
                          durationSec,
                        )
                      }
                      className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-sky-300/0 group-hover:bg-sky-300/60"
                    />
                  </div>
                )
              })}

              {resolvedVisuals.map(({ overlay, label, resolved }) => {
                const isDraggingThis =
                  activeDrag?.track === 'visual' && activeDrag.id === overlay.id
                const startSec = isDraggingThis
                  ? activeDrag.previewStartSec
                  : resolved.startSec
                const durSec = isDraggingThis
                  ? activeDrag.previewDurationSec
                  : overlay.durationSec
                const leftPct = (startSec / totalDurationSec) * 100
                const widthPct = Math.max(
                  1,
                  (durSec / totalDurationSec) * 100,
                )
                const isSelected =
                  selectedTrackItem?.track === 'visual' &&
                  selectedTrackItem.id === overlay.id
                return (
                  <div
                    key={overlay.id}
                    onPointerDown={(e) =>
                      startItemDrag(
                        e,
                        'visual',
                        overlay.id,
                        'move',
                        resolved.startSec,
                        overlay.durationSec,
                      )
                    }
                    onPointerMove={updateItemDrag}
                    onPointerUp={finishItemDrag}
                    onPointerCancel={finishItemDrag}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className={cn(
                      'group absolute inset-y-1 flex cursor-grab items-center overflow-hidden rounded border px-2 text-[10px] font-medium active:cursor-grabbing',
                      isSelected
                        ? 'z-20 border-cyan-300 bg-cyan-500/35 text-white ring-1 ring-cyan-300/70'
                        : 'border-cyan-500/50 bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/30',
                    )}
                  >
                    <div
                      onPointerDown={(e) =>
                        startItemDrag(
                          e,
                          'visual',
                          overlay.id,
                          'trim-left',
                          resolved.startSec,
                          overlay.durationSec,
                        )
                      }
                      className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-cyan-300/0 group-hover:bg-cyan-300/60"
                    />
                    {resolved.anchored && (
                      <Anchor className="mr-1 h-2.5 w-2.5 shrink-0 text-emerald-300" />
                    )}
                    <span className="truncate">{label}</span>
                    <div
                      onPointerDown={(e) =>
                        startItemDrag(
                          e,
                          'visual',
                          overlay.id,
                          'trim-right',
                          resolved.startSec,
                          overlay.durationSec,
                        )
                      }
                      className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-cyan-300/0 group-hover:bg-cyan-300/60"
                    />
                  </div>
                )
              })}
            </div>

            {/* Track 3: Captions */}
            <div className="relative h-9 border-b border-zinc-800/80 bg-zinc-950/20">
              {captionChunks.map((chunk) => {
                const leftPct = (chunk.startSec / totalDurationSec) * 100
                const widthPct = Math.max(
                  0.6,
                  ((chunk.endSec - chunk.startSec) / totalDurationSec) * 100,
                )
                const text = chunk.words.map((w) => w.text).join(' ')
                return (
                  <div
                    key={chunk.id}
                    onClick={() => onSeekTimelineSec(chunk.startSec)}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    title={`${text} (${chunk.startSec.toFixed(2)}s–${chunk.endSec.toFixed(2)}s)`}
                    className="absolute inset-y-1 flex cursor-pointer items-center overflow-hidden rounded border border-amber-400/40 bg-amber-400/15 px-1.5 text-[10px] text-amber-100 hover:bg-amber-400/25"
                  >
                    <span dir="auto" className="truncate">
                      {text}
                    </span>
                  </div>
                )
              })}
            </div>

            {/* Track 4: Audio / SFX */}
            <div
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) {
                  onSelectTrackItem(null)
                }
              }}
              className="relative h-11 bg-zinc-950/30"
            >
              {resolvedAudio.map(({ audio, durationSec, resolved }) => {
                const isDraggingThis =
                  activeDrag?.track === 'audio' && activeDrag.id === audio.id
                const startSec = isDraggingThis
                  ? activeDrag.previewStartSec
                  : resolved.startSec
                const durSec = isDraggingThis
                  ? activeDrag.previewDurationSec
                  : durationSec
                const leftPct = (startSec / totalDurationSec) * 100
                const widthPct = Math.max(
                  1,
                  (durSec / totalDurationSec) * 100,
                )
                const isSelected =
                  selectedTrackItem?.track === 'audio' &&
                  selectedTrackItem.id === audio.id
                return (
                  <div
                    key={audio.id}
                    onPointerDown={(e) =>
                      startItemDrag(
                        e,
                        'audio',
                        audio.id,
                        'move',
                        resolved.startSec,
                        durationSec,
                      )
                    }
                    onPointerMove={updateItemDrag}
                    onPointerUp={finishItemDrag}
                    onPointerCancel={finishItemDrag}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className={cn(
                      'group absolute inset-y-1 flex cursor-grab items-center overflow-hidden rounded border px-2 text-[10px] font-medium active:cursor-grabbing',
                      isSelected
                        ? 'z-20 border-violet-300 bg-violet-500/35 text-white ring-1 ring-violet-300/70'
                        : 'border-violet-500/50 bg-violet-500/20 text-violet-100 hover:bg-violet-500/30',
                    )}
                  >
                    <div
                      onPointerDown={(e) =>
                        startItemDrag(
                          e,
                          'audio',
                          audio.id,
                          'trim-left',
                          resolved.startSec,
                          durationSec,
                        )
                      }
                      className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize bg-violet-300/0 group-hover:bg-violet-300/60"
                    />
                    {resolved.anchored && (
                      <Anchor className="mr-1 h-2.5 w-2.5 shrink-0 text-emerald-300" />
                    )}
                    <span className="truncate">{audio.label}</span>
                    <div
                      onPointerDown={(e) =>
                        startItemDrag(
                          e,
                          'audio',
                          audio.id,
                          'trim-right',
                          resolved.startSec,
                          durationSec,
                        )
                      }
                      className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize bg-violet-300/0 group-hover:bg-violet-300/60"
                    />
                  </div>
                )
              })}
            </div>

            {/* Synced Playhead across Ruler & all 4 tracks */}
            <div
              style={{ left: `${playheadPct}%` }}
              className="pointer-events-none absolute inset-y-0 z-30 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_8px_rgba(255,255,255,0.85)]"
            >
              <div className="absolute top-0 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[1px] bg-white" />
            </div>
          </div>
        </div>
      </div>

      {/* Cut Chips Legend / Quick Toggles */}
      {allCuts.length > 0 && (
        <div className="flex max-h-20 flex-wrap items-center gap-1.5 overflow-y-auto pt-0.5">
          <span className="mr-1 font-mono text-[10px] text-zinc-500">
            {activeCuts.length} active cuts:
          </span>
          {allCuts.map((cut) => {
            const isActive = cut.status === 'active' && cut.enabled
            const dur = Math.max(0, cut.end - cut.start)
            const cutZoomBadge =
              cut.zoomPreset === '1.1x'
                ? '1.1×'
                : cut.zoomPreset === '1.15x'
                  ? '1.15×'
                  : null
            const cutHasSfx = Boolean(
              cut.cutSfxAssetId && cut.cutSfxAssetId !== 'none',
            )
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
                  <span className="font-medium">{getCutLabel(cut.reason)}</span>
                  <span className="font-mono opacity-80">
                    {formatDuration(cut.start)} ({dur.toFixed(1)}s)
                  </span>
                  {(cutZoomBadge || cutHasSfx) && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-amber-400/20 px-1 text-[9px] font-semibold text-amber-200">
                      {cutZoomBadge && <span>{cutZoomBadge}</span>}
                      {cutHasSfx && <span>♪</span>}
                    </span>
                  )}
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
