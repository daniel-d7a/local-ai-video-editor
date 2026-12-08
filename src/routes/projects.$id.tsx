import { type DragEvent, useEffect, useMemo, useRef, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { Player, type PlayerRef } from '@remotion/player'
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Captions,
  Check,
  Crop,
  Eye,
  Film,
  FolderOpen,
  Info,
  Layers,
  LayoutTemplate,
  ListVideo,
  Loader2,
  MessageSquareText,
  Minimize2,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  Wand2,
} from 'lucide-react'
import { AiDirectorPanel } from '~/components/AiDirectorPanel'
import { AiReviewPanel } from '~/components/AiReviewPanel'
import { AudioControls } from '~/components/AudioControls'
import { CaptionControls } from '~/components/CaptionControls'
import { CutPolishControls } from '~/components/CutPolishControls'
import { ExportControls } from '~/components/ExportControls'
import { GlossaryModal } from '~/components/GlossaryModal'
import { MediaBinPanel } from '~/components/MediaBinPanel'
import { OverlayInspector } from '~/components/OverlayInspector'
import { SafeZoneOverlay } from '~/components/SafeZoneOverlay'
import { SilenceControls } from '~/components/SilenceControls'
import {
  FourTrackTimeline,
  type SelectedTrackItem,
} from '~/components/FourTrackTimeline'
import { TranscriptPanel } from '~/components/TranscriptPanel'
import {
  createVideo2Clip,
  Video2Controls,
} from '~/components/Video2Controls'
import { VideoComposition } from '~/components/VideoComposition'
import { VideoSequenceBar } from '~/components/VideoSequenceBar'
import { WorkspacePanel } from '~/components/WorkspacePanel'
import {
  getDefaultWorkspaceLayout,
  loadWorkspaceLayout,
  type MainPanelId,
  moveItemByOffset,
  reorderList,
  saveWorkspaceLayout,
  type SidebarPanelId,
  type WorkspaceLayoutState,
} from '~/lib/workspace-layout'
import {
  type PreviewMode,
  buildUnifiedTimeline,
  deriveSilenceCuts,
  getUnifiedWordSourceTime,
  getVideo1Clips,
  mapWordsToUnifiedTimeline,
  mergeSilenceCutsForSource,
  sourceToTimelineSec,
  timelineToUnifiedPosition,
} from '~/lib/cuts'
import { getProject, readAllRawAnalyses } from '~/lib/project-store'
import type { ProposedAiDirectorPatch } from '~/lib/opencode'
import {
  ASPECT_RATIO_DIMENSIONS,
  type AspectRatio,
  type AudioTrackItem,
  type CutSegment,
  type MediaSource,
  type Project,
  type RawAnalysis,
  type SilenceSettings,
  type VideoClip,
  type VisualOverlayItem,
  type WhisperConfig,
  type WordTimestamp,
} from '~/lib/schema'
import { cn, formatDuration } from '~/lib/utils'

const fetchProjectById = createServerFn({ method: 'GET' })
  .validator((id: string) => id)
  .handler(async ({ data: id }) => {
    const project = await getProject(id)
    if (!project) return null
    const videoSourceIds = project.sources
      .filter((s) => s.kind === 'video')
      .map((s) => s.id)
    const rawAnalyses = await readAllRawAnalyses(
      id,
      videoSourceIds.length > 0 ? videoSourceIds : ['src-1'],
    )
    return { project, rawAnalyses }
  })

export const Route = createFileRoute('/projects/$id')({
  loader: async ({ params }) => {
    const data = await fetchProjectById({ data: params.id })
    if (!data) {
      throw new Error('Project not found')
    }
    return data
  },
  component: EditorPage,
  errorComponent: ({ error }) => (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 p-6 text-center text-zinc-100">
      <h1 className="text-lg font-semibold">Project could not be loaded</h1>
      <p className="mt-1 text-sm text-zinc-400">
        {error instanceof Error ? error.message : String(error)}
      </p>
      <Link
        to="/"
        className="mt-4 inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2 text-sm hover:border-zinc-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Projects
      </Link>
    </div>
  ),
})

function EditorPage() {
  const { project: initialProject, rawAnalyses: initialRawAnalyses } =
    Route.useLoaderData()
  const [project, setProject] = useState<Project>(initialProject)
  const [rawAnalyses, setRawAnalyses] =
    useState<Record<string, RawAnalysis>>(initialRawAnalyses)
  const primaryRawAnalysis =
    rawAnalyses['src-1'] ?? Object.values(rawAnalyses)[0] ?? null
  const [cropOffsetX, setCropOffsetX] = useState<number>(
    initialProject.sourceVideo.cropOffsetX,
  )
  const [whisperModel, setWhisperModel] = useState<WhisperConfig['model']>(
    initialProject.whisper.model,
  )
  const [computeType, setComputeType] = useState<WhisperConfig['computeType']>(
    initialProject.whisper.computeType,
  )
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [analyzingSourceId, setAnalyzingSourceId] = useState<string | null>(
    null,
  )
  const [analyzeStatusMessage, setAnalyzeStatusMessage] = useState<
    string | null
  >(null)
  const [analyzeError, setAnalyzeError] = useState<string | null>(null)
  const [isReviewing, setIsReviewing] = useState(false)
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [directorPatch, setDirectorPatch] =
    useState<ProposedAiDirectorPatch | null>(null)
  const [isDirectorRunning, setIsDirectorRunning] = useState(false)
  const [directorError, setDirectorError] = useState<string | null>(null)
  const [undoStack, setUndoStack] = useState<
    Array<{
      words: Project['words']
      cuts: Project['cuts']
      visualOverlays: Project['visualOverlays']
      audioClips: Project['audioClips']
    }>
  >([])
  const [redoStack, setRedoStack] = useState<
    Array<{
      words: Project['words']
      cuts: Project['cuts']
      visualOverlays: Project['visualOverlays']
      audioClips: Project['audioClips']
    }>
  >([])
  const [glossaryOpen, setGlossaryOpen] = useState(false)
  const [previewMode, setPreviewMode] = useState<PreviewMode>('edited')
  const [currentTimeSec, setCurrentTimeSec] = useState(0)
  const [selectedTrackItem, setSelectedTrackItem] =
    useState<SelectedTrackItem>(null)
  const [layout, setLayout] = useState<WorkspaceLayoutState>(() =>
    getDefaultWorkspaceLayout(),
  )
  const [draggingPanel, setDraggingPanel] = useState<{
    zone: 'main' | 'sidebar'
    id: string
  } | null>(null)
  const [dragOverPanelId, setDragOverPanelId] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const silenceSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clipSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autoDerivedRef = useRef(false)
  const playerRef = useRef<PlayerRef>(null)

  const videoSrc = `/api/projects/${project.id}/video`
  const dims = ASPECT_RATIO_DIMENSIONS[project.aspectRatio]
  const fps = project.fps || 30
  const durationSec =
    project.sourceVideo.durationSec > 0 ? project.sourceVideo.durationSec : 10

  const video1Clips = useMemo(() => getVideo1Clips(project), [project])
  const editedTimeline = useMemo(
    () => buildUnifiedTimeline(project, 'edited'),
    [project],
  )
  const timeline = useMemo(
    () =>
      previewMode === 'edited'
        ? editedTimeline
        : buildUnifiedTimeline(project, 'full'),
    [project, previewMode, editedTimeline],
  )
  const durationInFrames = Math.max(
    1,
    Math.round(timeline.totalDurationSec * fps),
  )
  const unifiedPosition = useMemo(
    () =>
      timelineToUnifiedPosition(
        currentTimeSec,
        timeline.segments,
        video1Clips,
      ),
    [currentTimeSec, timeline.segments, video1Clips],
  )
  const mappedWords = useMemo(
    () => mapWordsToUnifiedTimeline(project, timeline.segments, previewMode),
    [project, timeline.segments, previewMode],
  )
  const orderedTranscriptWords = useMemo(
    () =>
      mappedWords.length > 0
        ? mappedWords.map((item) => item.word)
        : project.words,
    [mappedWords, project.words],
  )

  // Load persisted panel order & collapse state after hydration
  useEffect(() => {
    setLayout(loadWorkspaceLayout())
  }, [])

  // Auto-expand the matching inspector panel when a track item is selected
  useEffect(() => {
    if (!selectedTrackItem) return
    const targetPanel: SidebarPanelId | null =
      selectedTrackItem.track === 'video2'
        ? 'video2'
        : selectedTrackItem.track === 'visual'
          ? 'overlays'
          : selectedTrackItem.track === 'audio'
            ? 'audio'
            : null
    if (!targetPanel) return
    setLayout((prev) => {
      if (!prev.sidebarCollapsed[targetPanel]) return prev
      const next: WorkspaceLayoutState = {
        ...prev,
        sidebarCollapsed: { ...prev.sidebarCollapsed, [targetPanel]: false },
      }
      saveWorkspaceLayout(next)
      return next
    })
  }, [selectedTrackItem])

  function updateLayout(
    updater: (prev: WorkspaceLayoutState) => WorkspaceLayoutState,
  ) {
    setLayout((prev) => {
      const next = updater(prev)
      saveWorkspaceLayout(next)
      return next
    })
  }

  function toggleMainCollapse(id: string) {
    const pid = id as MainPanelId
    updateLayout((prev) => ({
      ...prev,
      mainCollapsed: {
        ...prev.mainCollapsed,
        [pid]: !prev.mainCollapsed[pid],
      },
    }))
  }

  function focusMainPanel(id: string) {
    const pid = id as MainPanelId
    updateLayout((prev) => {
      const nextCollapsed = { ...prev.mainCollapsed }
      for (const k of prev.mainOrder) {
        nextCollapsed[k] = k !== pid
      }
      return { ...prev, mainCollapsed: nextCollapsed }
    })
  }

  function toggleSidebarCollapse(id: string) {
    const pid = id as SidebarPanelId
    updateLayout((prev) => ({
      ...prev,
      sidebarCollapsed: {
        ...prev.sidebarCollapsed,
        [pid]: !prev.sidebarCollapsed[pid],
      },
    }))
  }

  function focusSidebarPanel(id: string) {
    const pid = id as SidebarPanelId
    updateLayout((prev) => {
      const nextCollapsed = { ...prev.sidebarCollapsed }
      for (const k of prev.sidebarOrder) {
        nextCollapsed[k] = k !== pid
      }
      return { ...prev, sidebarCollapsed: nextCollapsed }
    })
  }

  function collapseAllPanels() {
    updateLayout((prev) => {
      const mainCollapsed = { ...prev.mainCollapsed }
      for (const k of prev.mainOrder) mainCollapsed[k] = true
      const sidebarCollapsed = { ...prev.sidebarCollapsed }
      for (const k of prev.sidebarOrder) sidebarCollapsed[k] = true
      return { ...prev, mainCollapsed, sidebarCollapsed }
    })
  }

  function resetWorkspaceLayout() {
    const defaults = getDefaultWorkspaceLayout()
    setLayout(defaults)
    saveWorkspaceLayout(defaults)
  }

  function handlePanelDragStart(
    zone: 'main' | 'sidebar',
    id: string,
    e: DragEvent<HTMLElement>,
  ) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', `${zone}:${id}`)
    setDraggingPanel({ zone, id })
  }

  function handlePanelDragOver(
    zone: 'main' | 'sidebar',
    id: string,
    e: DragEvent<HTMLElement>,
  ) {
    if (!draggingPanel || draggingPanel.zone !== zone || draggingPanel.id === id) {
      return
    }
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (dragOverPanelId !== id) {
      setDragOverPanelId(id)
    }
  }

  function handlePanelDrop(
    zone: 'main' | 'sidebar',
    targetId: string,
    e: DragEvent<HTMLElement>,
  ) {
    e.preventDefault()
    if (!draggingPanel || draggingPanel.zone !== zone) return
    const sourceId = draggingPanel.id
    setDraggingPanel(null)
    setDragOverPanelId(null)
    if (sourceId === targetId) return
    if (zone === 'main') {
      updateLayout((prev) => ({
        ...prev,
        mainOrder: reorderList(
          prev.mainOrder,
          sourceId as MainPanelId,
          targetId as MainPanelId,
        ),
      }))
    } else {
      updateLayout((prev) => ({
        ...prev,
        sidebarOrder: reorderList(
          prev.sidebarOrder,
          sourceId as SidebarPanelId,
          targetId as SidebarPanelId,
        ),
      }))
    }
  }

  function handlePanelDragEnd() {
    setDraggingPanel(null)
    setDragOverPanelId(null)
  }

  // Fallback: if ffprobe was unavailable at creation time, read metadata via browser <video>
  useEffect(() => {
    if (project.sourceVideo.durationSec > 0 && project.sourceVideo.width > 0) {
      return
    }
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.src = videoSrc
    video.onloadedmetadata = async () => {
      const probedDuration = Number.isFinite(video.duration)
        ? video.duration
        : 0
      const probedWidth = video.videoWidth || 0
      const probedHeight = video.videoHeight || 0
      if (probedDuration > 0 || probedWidth > 0) {
        const res = await fetch(`/api/projects/${project.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceVideo: {
              durationSec: probedDuration,
              width: probedWidth,
              height: probedHeight,
            },
          }),
        })
        if (res.ok) {
          const data = (await res.json()) as { project: Project }
          setProject(data.project)
        }
      }
    }
    return () => {
      video.src = ''
    }
  }, [
    project.id,
    project.sourceVideo.durationSec,
    project.sourceVideo.width,
    videoSrc,
  ])

  useEffect(() => {
    const player = playerRef.current
    if (!player) return

    const onFrame = (e: { detail: { frame: number } }) => {
      setCurrentTimeSec(e.detail.frame / fps)
    }

    player.addEventListener('frameupdate', onFrame)
    player.addEventListener('timeupdate', onFrame)
    return () => {
      player.removeEventListener('frameupdate', onFrame)
      player.removeEventListener('timeupdate', onFrame)
    }
  }, [fps, project.id])

  // Auto-derive silence cuts once if rawAnalyses are present but no silence cuts exist yet
  useEffect(() => {
    if (autoDerivedRef.current) return
    const analysisEntries = Object.entries(rawAnalyses).filter(
      ([, a]) => a.speechIntervals.length > 0,
    )
    if (analysisEntries.length === 0) return
    if (durationSec <= 0) return
    const hasSilenceCuts = project.cuts.some((c) => c.reason === 'silence')
    if (hasSilenceCuts) {
      autoDerivedRef.current = true
      return
    }
    autoDerivedRef.current = true
    let merged = project.cuts
    for (const [sourceId, analysis] of analysisEntries) {
      const source = project.sources.find((s) => s.id === sourceId)
      const targetDur =
        source && source.durationSec > 0
          ? source.durationSec
          : analysis.durationSec > 0
            ? analysis.durationSec
            : durationSec
      const silenceCuts = deriveSilenceCuts(
        analysis.speechIntervals,
        targetDur,
        project.silenceSettings,
        sourceId,
      )
      merged = mergeSilenceCutsForSource(merged, silenceCuts, sourceId)
    }
    if (merged !== project.cuts) {
      setProject((prev) => ({ ...prev, cuts: merged }))
      void persistPatch({ cuts: merged })
    }
  }, [rawAnalyses, durationSec, project.cuts, project.silenceSettings, project.sources])

  async function persistPatch(patch: Record<string, unknown>) {
    setSaveState('saving')
    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (res.ok) {
        const data = (await res.json()) as { project: Project }
        setProject(data.project)
        setSaveState('saved')
        setTimeout(() => setSaveState('idle'), 1500)
      }
    } catch {
      setSaveState('idle')
    }
  }

  function handleCropChange(nextOffset: number) {
    const clamped = Math.max(-1, Math.min(1, Number(nextOffset.toFixed(2))))
    setCropOffsetX(clamped)
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      void persistPatch({ sourceVideo: { cropOffsetX: clamped } })
    }, 250)
  }

  function handleAspectRatioChange(nextRatio: AspectRatio) {
    setProject((prev) => ({ ...prev, aspectRatio: nextRatio }))
    void persistPatch({ aspectRatio: nextRatio })
  }

  async function handleAnalyzeSpeech(options?: {
    sourceId?: string
    analyzeAll?: boolean
  }) {
    setIsAnalyzing(true)
    setAnalyzingSourceId(options?.sourceId ?? null)
    setAnalyzeStatusMessage('Starting speech analysis...')
    setAnalyzeError(null)
    try {
      const startRes = await fetch(`/api/projects/${project.id}/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: whisperModel,
          computeType,
          ...(options?.sourceId ? { sourceId: options.sourceId } : {}),
          ...(options?.analyzeAll ? { analyzeAll: true } : {}),
        }),
      })
      const startData = (await startRes.json().catch(() => ({}))) as {
        jobId?: string
        error?: string
      }
      if (!startRes.ok || !startData.jobId) {
        throw new Error(startData.error || 'Failed to start speech analysis')
      }

      const jobId = startData.jobId
      while (true) {
        await new Promise((r) => setTimeout(r, 1000))
        const pollRes = await fetch(
          `/api/projects/${project.id}/analyze?jobId=${encodeURIComponent(jobId)}`,
        )
        const job = (await pollRes.json().catch(() => ({}))) as {
          status?: 'running' | 'done' | 'error'
          message?: string
          project?: Project
          rawAnalyses?: Record<string, RawAnalysis>
          rawAnalysis?: RawAnalysis | null
          error?: string
          details?: string
        }

        if (!pollRes.ok) {
          throw new Error(job.error || 'Failed to check analysis progress')
        }

        if (job.message) {
          setAnalyzeStatusMessage(job.message)
        }

        if (job.status === 'done' && job.project) {
          setProject(job.project)
          if (job.rawAnalyses) {
            setRawAnalyses(job.rawAnalyses)
          } else if (job.rawAnalysis) {
            const sid = options?.sourceId ?? 'src-1'
            setRawAnalyses((prev) => ({ ...prev, [sid]: job.rawAnalysis! }))
          }
          break
        }

        if (job.status === 'error') {
          const msg = [job.error, job.details].filter(Boolean).join(': ')
          throw new Error(msg || 'Speech analysis failed')
        }
      }
    } catch (err) {
      setAnalyzeError(
        err instanceof Error ? err.message : 'Speech analysis failed',
      )
    } finally {
      setIsAnalyzing(false)
      setAnalyzingSourceId(null)
      setAnalyzeStatusMessage(null)
    }
  }

  function handleAddToVideo1(source: MediaSource) {
    if (source.kind !== 'video') return
    const existingVideo1 = project.videoClips
      .filter((c) => c.track === 'video1')
      .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
    const otherClips = project.videoClips.filter((c) => c.track !== 'video1')

    const nextClip: VideoClip = {
      id: `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      sourceId: source.id,
      track: 'video1',
      sourceStartSec: 0,
      sourceEndSec: source.durationSec > 0 ? source.durationSec : 0,
      orderIndex: existingVideo1.length,
      muteAudio: false,
      zoomPreset: 'none',
    }
    const nextVideoClips = [...existingVideo1, nextClip, ...otherClips]
    setProject((prev) => ({ ...prev, videoClips: nextVideoClips }))
    void persistPatch({ videoClips: nextVideoClips })
  }

  function handleMoveVideo1Clip(clipId: string, direction: 'left' | 'right') {
    const existingVideo1 = project.videoClips
      .filter((c) => c.track === 'video1')
      .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
    const otherClips = project.videoClips.filter((c) => c.track !== 'video1')
    const idx = existingVideo1.findIndex((c) => c.id === clipId)
    if (idx === -1) return

    const swapIdx = direction === 'left' ? idx - 1 : idx + 1
    if (swapIdx < 0 || swapIdx >= existingVideo1.length) return

    const reordered = [...existingVideo1]
    const [moved] = reordered.splice(idx, 1)
    reordered.splice(swapIdx, 0, moved)

    const normalized = reordered.map((c, i) => ({ ...c, orderIndex: i }))
    const nextVideoClips = [...normalized, ...otherClips]
    setProject((prev) => ({ ...prev, videoClips: nextVideoClips }))
    void persistPatch({ videoClips: nextVideoClips })
  }

  function handleTrimVideo1Clip(
    clipId: string,
    sourceStartSec: number,
    sourceEndSec: number,
  ) {
    const nextVideoClips = project.videoClips.map((c) =>
      c.id === clipId ? { ...c, sourceStartSec, sourceEndSec } : c,
    )
    setProject((prev) => ({ ...prev, videoClips: nextVideoClips }))
    if (clipSaveTimerRef.current) clearTimeout(clipSaveTimerRef.current)
    clipSaveTimerRef.current = setTimeout(() => {
      void persistPatch({ videoClips: nextVideoClips })
    }, 250)
  }

  function handleRemoveVideo1Clip(clipId: string) {
    const existingVideo1 = project.videoClips
      .filter((c) => c.track === 'video1')
      .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
    if (existingVideo1.length <= 1) return

    const otherClips = project.videoClips.filter((c) => c.track !== 'video1')
    const remaining = existingVideo1
      .filter((c) => c.id !== clipId)
      .map((c, i) => ({ ...c, orderIndex: i }))
    const nextVideoClips = [...remaining, ...otherClips]
    setProject((prev) => ({ ...prev, videoClips: nextVideoClips }))
    void persistPatch({ videoClips: nextVideoClips })
  }

  function handleUpdateVideoClips(nextVideoClips: VideoClip[]) {
    setProject((prev) => ({ ...prev, videoClips: nextVideoClips }))
    void persistPatch({ videoClips: nextVideoClips })
  }

  function handleUpdateVisualOverlays(nextVisualOverlays: VisualOverlayItem[]) {
    setProject((prev) => ({ ...prev, visualOverlays: nextVisualOverlays }))
    void persistPatch({ visualOverlays: nextVisualOverlays })
  }

  function handleUpdateAudioClips(nextAudioClips: AudioTrackItem[]) {
    setProject((prev) => ({ ...prev, audioClips: nextAudioClips }))
    void persistPatch({ audioClips: nextAudioClips })
  }

  function handleSeekToWord(word: WordTimestamp) {
    const mapped = mappedWords.find((m) => m.word.id === word.id)
    let targetSec: number
    if (mapped) {
      if (previewMode === 'edited') {
        if (mapped.timelineStartSec !== null) {
          targetSec = mapped.timelineStartSec
        } else {
          const clipSegments = timeline.segments.filter(
            (s) => !s.clipId || s.clipId === mapped.clipId,
          )
          targetSec = sourceToTimelineSec(
            word.startSec,
            clipSegments,
            mapped.sourceId,
          )
        }
      } else {
        targetSec = mapped.unifiedFullStartSec
      }
    } else {
      const unified = getUnifiedWordSourceTime(word, video1Clips)
      targetSec =
        previewMode === 'edited'
          ? sourceToTimelineSec(
              word.startSec,
              timeline.segments,
              word.sourceId ?? 'src-1',
            )
          : (unified?.unifiedFullStartSec ?? word.startSec)
    }
    const targetFrame = Math.max(0, Math.round(targetSec * fps))
    playerRef.current?.seekTo(targetFrame)
    setCurrentTimeSec(targetSec)
  }

  function handleSeekTimelineSec(targetSec: number) {
    const clamped = Math.max(0, Math.min(timeline.totalDurationSec, targetSec))
    const targetFrame = Math.max(0, Math.round(clamped * fps))
    playerRef.current?.seekTo(targetFrame)
    setCurrentTimeSec(clamped)
  }

  function handleSeekUnifiedFullSec(targetFullSec: number) {
    if (previewMode === 'full') {
      handleSeekTimelineSec(targetFullSec)
      return
    }
    const clip =
      video1Clips.find(
        (c) =>
          targetFullSec >= c.fullStartSec && targetFullSec <= c.fullEndSec,
      ) ?? video1Clips[video1Clips.length - 1]
    if (!clip) {
      handleSeekTimelineSec(targetFullSec)
      return
    }
    const clipLocalSec =
      clip.sourceStartSec + (targetFullSec - clip.fullStartSec)
    const clipSegments = timeline.segments.filter(
      (s) => !s.clipId || s.clipId === clip.clip.id,
    )
    const targetTimelineSec = sourceToTimelineSec(
      clipLocalSec,
      clipSegments,
      clip.sourceId,
    )
    handleSeekTimelineSec(targetTimelineSec)
  }

  function handlePreviewModeChange(nextMode: PreviewMode) {
    if (nextMode === previewMode) return
    const currentFullSec =
      previewMode === 'edited'
        ? unifiedPosition.unifiedFullSec
        : currentTimeSec
    const nextTimeline = buildUnifiedTimeline(project, nextMode)
    let nextTime = currentFullSec
    if (nextMode === 'edited') {
      const clip =
        video1Clips.find(
          (c) =>
            currentFullSec >= c.fullStartSec && currentFullSec <= c.fullEndSec,
        ) ?? video1Clips[video1Clips.length - 1]
      if (clip) {
        const clipLocalSec =
          clip.sourceStartSec + (currentFullSec - clip.fullStartSec)
        const clipSegments = nextTimeline.segments.filter(
          (s) => !s.clipId || s.clipId === clip.clip.id,
        )
        nextTime = sourceToTimelineSec(
          clipLocalSec,
          clipSegments,
          clip.sourceId,
        )
      } else {
        nextTime = sourceToTimelineSec(currentFullSec, nextTimeline.segments)
      }
    }
    setPreviewMode(nextMode)
    setCurrentTimeSec(nextTime)
    requestAnimationFrame(() => {
      playerRef.current?.seekTo(Math.max(0, Math.round(nextTime * fps)))
    })
  }

  function handleSilenceSettingsChange(nextSettings: SilenceSettings) {
    let nextCuts = project.cuts
    for (const [sourceId, analysis] of Object.entries(rawAnalyses)) {
      if (analysis.speechIntervals.length === 0) continue
      const source = project.sources.find((s) => s.id === sourceId)
      const targetDur =
        source && source.durationSec > 0
          ? source.durationSec
          : analysis.durationSec > 0
            ? analysis.durationSec
            : durationSec
      nextCuts = mergeSilenceCutsForSource(
        nextCuts,
        deriveSilenceCuts(
          analysis.speechIntervals,
          targetDur,
          nextSettings,
          sourceId,
        ),
        sourceId,
      )
    }

    setProject((prev) => ({
      ...prev,
      silenceSettings: nextSettings,
      cuts: nextCuts,
    }))

    if (silenceSaveTimerRef.current) {
      clearTimeout(silenceSaveTimerRef.current)
    }
    silenceSaveTimerRef.current = setTimeout(() => {
      void persistPatch({
        silenceSettings: nextSettings,
        cuts: nextCuts,
      })
    }, 250)
  }

  function handleToggleCut(cutId: string) {
    const nextCuts: CutSegment[] = project.cuts.map((c) => {
      if (c.id !== cutId) return c
      const isActive = c.status === 'active' && c.enabled
      return isActive
        ? { ...c, status: 'rejected', enabled: false }
        : { ...c, status: 'active', enabled: true }
    })
    setProject((prev) => ({ ...prev, cuts: nextCuts }))
    void persistPatch({ cuts: nextCuts })
  }

  function handleDeleteManualCut(cutId: string) {
    const nextCuts = project.cuts.filter((c) => c.id !== cutId)
    setProject((prev) => ({ ...prev, cuts: nextCuts }))
    void persistPatch({ cuts: nextCuts })
  }

  function handleToggleManualCutRange(
    startSec: number,
    endSec: number,
    existingCutId?: string,
    sourceId?: string,
  ) {
    let nextCuts: CutSegment[]
    if (existingCutId) {
      nextCuts = project.cuts.filter((c) => c.id !== existingCutId)
    } else {
      const newCut: CutSegment = {
        id: `manual-${Date.now()}-${Math.round(startSec * 1000)}`,
        sourceId: sourceId ?? unifiedPosition.sourceId,
        start: Math.round(startSec * 1000) / 1000,
        end: Math.round(endSec * 1000) / 1000,
        reason: 'manual',
        status: 'active',
        enabled: true,
        zoomPreset: 'none',
      }
      nextCuts = [...project.cuts, newCut].sort(
        (a, b) => a.start - b.start || a.end - b.end,
      )
    }
    setProject((prev) => ({ ...prev, cuts: nextCuts }))
    void persistPatch({ cuts: nextCuts })
  }

  function pushUndoSnapshot(prev: Project) {
    setUndoStack((s) => [
      ...s.slice(-29),
      {
        words: prev.words,
        cuts: prev.cuts,
        visualOverlays: prev.visualOverlays,
        audioClips: prev.audioClips,
      },
    ])
    setRedoStack([])
  }

  function applyWordsAndCutsChange(
    updater: (prev: Project) => { words: Project['words']; cuts: Project['cuts'] },
  ) {
    setProject((prev) => {
      pushUndoSnapshot(prev)
      const next = updater(prev)
      void persistPatch({ words: next.words, cuts: next.cuts })
      return { ...prev, words: next.words, cuts: next.cuts }
    })
  }

  function handleUndo() {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack
      const previous = stack[stack.length - 1]
      setRedoStack((r) => [
        ...r,
        {
          words: project.words,
          cuts: project.cuts,
          visualOverlays: project.visualOverlays,
          audioClips: project.audioClips,
        },
      ])
      setProject((p) => ({
        ...p,
        words: previous.words,
        cuts: previous.cuts,
        visualOverlays: previous.visualOverlays,
        audioClips: previous.audioClips,
      }))
      void persistPatch({
        words: previous.words,
        cuts: previous.cuts,
        visualOverlays: previous.visualOverlays,
        audioClips: previous.audioClips,
      })
      return stack.slice(0, -1)
    })
  }

  function handleRedo() {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack
      const next = stack[stack.length - 1]
      setUndoStack((u) => [
        ...u,
        {
          words: project.words,
          cuts: project.cuts,
          visualOverlays: project.visualOverlays,
          audioClips: project.audioClips,
        },
      ])
      setProject((p) => ({
        ...p,
        words: next.words,
        cuts: next.cuts,
        visualOverlays: next.visualOverlays,
        audioClips: next.audioClips,
      }))
      void persistPatch({
        words: next.words,
        cuts: next.cuts,
        visualOverlays: next.visualOverlays,
        audioClips: next.audioClips,
      })
      return stack.slice(0, -1)
    })
  }

  async function handleRunAiReview() {
    if (project.words.length === 0 || isReviewing) return
    setIsReviewing(true)
    setReviewError(null)
    try {
      const res = await fetch(`/api/projects/${project.id}/ai-review`, {
        method: 'POST',
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || 'AI review failed')
      }
      pushUndoSnapshot(project)
      setProject(data.project)
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'AI review failed')
    } finally {
      setIsReviewing(false)
    }
  }

  async function handleRunAiDirector(
    mode: 'auto-suggest' | 'prompt',
    prompt?: string,
  ) {
    if (project.words.length === 0 || isDirectorRunning) return
    setIsDirectorRunning(true)
    setDirectorError(null)
    try {
      const res = await fetch(`/api/projects/${project.id}/ai-director`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, prompt }),
      })
      const data = (await res.json()) as {
        patch?: ProposedAiDirectorPatch
        error?: string
      }
      if (!res.ok || !data.patch) {
        throw new Error(data.error || 'AI Director failed')
      }
      setDirectorPatch(data.patch)
    } catch (err) {
      setDirectorError(
        err instanceof Error ? err.message : 'AI Director failed',
      )
    } finally {
      setIsDirectorRunning(false)
    }
  }

  function handleAcceptDirectorOverlay(patchId: string) {
    if (!directorPatch) return
    const item = directorPatch.visualOverlays.find((o) => o.id === patchId)
    if (!item || item.status === 'accepted') return
    const acceptedOverlay = {
      ...item.overlay,
      aiReview: { status: 'accepted' as const, reason: item.reason },
    }
    setProject((prev) => {
      pushUndoSnapshot(prev)
      const nextOverlays = [...prev.visualOverlays, acceptedOverlay]
      void persistPatch({ visualOverlays: nextOverlays })
      return { ...prev, visualOverlays: nextOverlays }
    })
    setDirectorPatch((prev) =>
      prev
        ? {
            ...prev,
            visualOverlays: prev.visualOverlays.map((o) =>
              o.id === patchId ? { ...o, status: 'accepted' } : o,
            ),
          }
        : null,
    )
  }

  function handleRejectDirectorOverlay(patchId: string) {
    setDirectorPatch((prev) =>
      prev
        ? {
            ...prev,
            visualOverlays: prev.visualOverlays.map((o) =>
              o.id === patchId ? { ...o, status: 'rejected' } : o,
            ),
          }
        : null,
    )
  }

  function handleAcceptDirectorCutPolish(patchId: string) {
    if (!directorPatch) return
    const item = directorPatch.cutPolish.find((c) => c.id === patchId)
    if (!item || item.status === 'accepted') return
    setProject((prev) => {
      pushUndoSnapshot(prev)
      const nextCuts = prev.cuts.map((c) =>
        c.id === item.cutId
          ? {
              ...c,
              zoomPreset: item.zoomPreset,
              ...(item.cutSfxAssetId
                ? { cutSfxAssetId: item.cutSfxAssetId }
                : {}),
            }
          : c,
      )
      void persistPatch({ cuts: nextCuts })
      return { ...prev, cuts: nextCuts }
    })
    setDirectorPatch((prev) =>
      prev
        ? {
            ...prev,
            cutPolish: prev.cutPolish.map((c) =>
              c.id === patchId ? { ...c, status: 'accepted' } : c,
            ),
          }
        : null,
    )
  }

  function handleRejectDirectorCutPolish(patchId: string) {
    setDirectorPatch((prev) =>
      prev
        ? {
            ...prev,
            cutPolish: prev.cutPolish.map((c) =>
              c.id === patchId ? { ...c, status: 'rejected' } : c,
            ),
          }
        : null,
    )
  }

  function handleAcceptDirectorSfx(patchId: string) {
    if (!directorPatch) return
    const item = directorPatch.sfxClips.find((s) => s.id === patchId)
    if (!item || item.status === 'accepted') return
    setProject((prev) => {
      pushUndoSnapshot(prev)
      const nextAudio = [...prev.audioClips, item.clip]
      void persistPatch({ audioClips: nextAudio })
      return { ...prev, audioClips: nextAudio }
    })
    setDirectorPatch((prev) =>
      prev
        ? {
            ...prev,
            sfxClips: prev.sfxClips.map((s) =>
              s.id === patchId ? { ...s, status: 'accepted' } : s,
            ),
          }
        : null,
    )
  }

  function handleRejectDirectorSfx(patchId: string) {
    setDirectorPatch((prev) =>
      prev
        ? {
            ...prev,
            sfxClips: prev.sfxClips.map((s) =>
              s.id === patchId ? { ...s, status: 'rejected' } : s,
            ),
          }
        : null,
    )
  }

  function handleAcceptAllDirectorPatches() {
    if (!directorPatch) return
    const pendingOverlays = directorPatch.visualOverlays.filter(
      (o) => o.status === 'pending',
    )
    const pendingCuts = directorPatch.cutPolish.filter(
      (c) => c.status === 'pending',
    )
    const pendingSfx = directorPatch.sfxClips.filter(
      (s) => s.status === 'pending',
    )
    if (
      pendingOverlays.length === 0 &&
      pendingCuts.length === 0 &&
      pendingSfx.length === 0
    ) {
      return
    }

    setProject((prev) => {
      pushUndoSnapshot(prev)
      const addedOverlays = pendingOverlays.map((item) => ({
        ...item.overlay,
        aiReview: { status: 'accepted' as const, reason: item.reason },
      }))
      const cutMap = new Map(pendingCuts.map((c) => [c.cutId, c]))
      const nextCuts = prev.cuts.map((c) => {
        const match = cutMap.get(c.id)
        return match
          ? {
              ...c,
              zoomPreset: match.zoomPreset,
              ...(match.cutSfxAssetId
                ? { cutSfxAssetId: match.cutSfxAssetId }
                : {}),
            }
          : c
      })
      const addedAudio = pendingSfx.map((item) => item.clip)
      const nextOverlays = [...prev.visualOverlays, ...addedOverlays]
      const nextAudio = [...prev.audioClips, ...addedAudio]
      void persistPatch({
        cuts: nextCuts,
        visualOverlays: nextOverlays,
        audioClips: nextAudio,
      })
      return {
        ...prev,
        cuts: nextCuts,
        visualOverlays: nextOverlays,
        audioClips: nextAudio,
      }
    })

    setDirectorPatch((prev) =>
      prev
        ? {
            ...prev,
            visualOverlays: prev.visualOverlays.map((o) =>
              o.status === 'pending' ? { ...o, status: 'accepted' } : o,
            ),
            cutPolish: prev.cutPolish.map((c) =>
              c.status === 'pending' ? { ...c, status: 'accepted' } : c,
            ),
            sfxClips: prev.sfxClips.map((s) =>
              s.status === 'pending' ? { ...s, status: 'accepted' } : s,
            ),
          }
        : null,
    )
  }

  function handleAcceptRetake(cutId: string) {
    applyWordsAndCutsChange((prev) => ({
      words: prev.words,
      cuts: prev.cuts.map((c) =>
        c.id === cutId ? { ...c, status: 'active', enabled: true } : c,
      ),
    }))
  }

  function handleRejectRetake(cutId: string) {
    applyWordsAndCutsChange((prev) => ({
      words: prev.words,
      cuts: prev.cuts.map((c) =>
        c.id === cutId ? { ...c, status: 'rejected', enabled: false } : c,
      ),
    }))
  }

  function handleAcceptAllRetakes() {
    applyWordsAndCutsChange((prev) => ({
      words: prev.words,
      cuts: prev.cuts.map((c) =>
        c.reason === 'retake' && c.status === 'pending'
          ? { ...c, status: 'active', enabled: true }
          : c,
      ),
    }))
  }

  function handleAcceptSpellingFix(wordId: string) {
    applyWordsAndCutsChange((prev) => ({
      cuts: prev.cuts,
      words: prev.words.map((w) =>
        w.id === wordId && w.aiFix
          ? {
              ...w,
              displayText: w.aiFix.suggestedText,
              aiFix: { ...w.aiFix, status: 'accepted' },
            }
          : w,
      ),
    }))
  }

  function handleRejectSpellingFix(wordId: string) {
    applyWordsAndCutsChange((prev) => ({
      cuts: prev.cuts,
      words: prev.words.map((w) =>
        w.id === wordId && w.aiFix
          ? { ...w, aiFix: { ...w.aiFix, status: 'rejected' } }
          : w,
      ),
    }))
  }

  function handleAcceptAllSpellingFixes() {
    applyWordsAndCutsChange((prev) => ({
      cuts: prev.cuts,
      words: prev.words.map((w) =>
        w.aiFix?.status === 'pending'
          ? {
              ...w,
              displayText: w.aiFix.suggestedText,
              aiFix: { ...w.aiFix, status: 'accepted' },
            }
          : w,
      ),
    }))
  }

  function handleRejectAllSpellingFixes() {
    applyWordsAndCutsChange((prev) => ({
      cuts: prev.cuts,
      words: prev.words.map((w) =>
        w.aiFix?.status === 'pending'
          ? { ...w, aiFix: { ...w.aiFix, status: 'rejected' } }
          : w,
      ),
    }))
  }

  function handleSeekToSec(sourceSec: number) {
    const targetTimelineSec =
      previewMode === 'edited'
        ? sourceToTimelineSec(sourceSec, timeline.segments)
        : sourceSec
    const targetFrame = Math.max(
      0,
      Math.min(durationInFrames - 1, Math.round(targetTimelineSec * fps)),
    )
    playerRef.current?.seekTo(targetFrame)
    setCurrentTimeSec(targetTimelineSec)
  }

  async function handleUpdateWord(wordId: string, displayText: string) {
    const nextWords = project.words.map((w) =>
      w.id === wordId ? { ...w, displayText } : w,
    )
    setProject((prev) => ({ ...prev, words: nextWords }))
    await persistPatch({ words: nextWords })
  }

  // Constrain player preview box height/width cleanly in the viewport
  const playerWrapperStyle =
    project.aspectRatio === '9:16'
      ? { width: 'min(100%, 300px)' }
      : project.aspectRatio === '1:1'
        ? { width: 'min(100%, 420px)' }
        : { width: 'min(100%, 720px)' }

  const activeCutCount = project.cuts.filter(
    (c) => c.status === 'active' && c.enabled,
  ).length
  const pendingRetakesCount = project.cuts.filter(
    (c) => c.reason === 'retake' && c.status === 'pending',
  ).length
  const pendingFixesCount = project.words.filter(
    (w) => w.aiFix?.status === 'pending',
  ).length
  const pendingDirectorCount = directorPatch
    ? directorPatch.visualOverlays.filter((o) => o.status === 'pending').length +
      directorPatch.cutPolish.filter((c) => c.status === 'pending').length +
      directorPatch.sfxClips.filter((s) => s.status === 'pending').length
    : 0
  const video2Count = project.videoClips.filter(
    (c) => c.track === 'video2',
  ).length

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100 lg:h-screen lg:overflow-hidden">
      {/* Top Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 bg-zinc-950 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Projects
          </Link>
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4 text-amber-400" />
            <h1 className="text-sm font-semibold text-zinc-100">
              {project.name}
            </h1>
            <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-300">
              {project.aspectRatio} · {dims.width}×{dims.height}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-zinc-400">
          {saveState === 'saving' && <span>Saving...</span>}
          {saveState === 'saved' && (
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              Saved
            </span>
          )}
          <button
            type="button"
            onClick={collapseAllPanels}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
            title="Collapse all workspace bars"
          >
            <Minimize2 className="h-3 w-3 text-zinc-400" />
            Collapse All
          </button>
          <button
            type="button"
            onClick={resetWorkspaceLayout}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
            title="Restore default panel order and open state"
          >
            <RotateCcw className="h-3 w-3 text-zinc-400" />
            Reset Layout
          </button>
        </div>
      </header>

      {/* Main Editor Workspace */}
      <div className="grid min-h-0 flex-1 lg:grid-cols-[1fr_360px]">
        {/* Video Canvas + Timeline + Collapsible/Reorderable Workbars */}
        <main className="flex min-h-0 flex-col gap-4 bg-zinc-950 p-4 lg:overflow-y-auto lg:p-5">
          {/* Analyze Speech Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="whisper-model"
                  className="text-xs font-medium text-zinc-400"
                >
                  Model
                </label>
                <select
                  id="whisper-model"
                  value={whisperModel}
                  disabled={isAnalyzing}
                  onChange={(e) => {
                    const next = e.target.value as WhisperConfig['model']
                    setWhisperModel(next)
                    void persistPatch({ whisper: { model: next } })
                  }}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-400/60 focus:outline-none disabled:opacity-50"
                >
                  <option value="large-v3-turbo">large-v3-turbo</option>
                  <option value="large-v3">large-v3</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="whisper-compute"
                  className="text-xs font-medium text-zinc-400"
                >
                  Compute
                </label>
                <select
                  id="whisper-compute"
                  value={computeType}
                  disabled={isAnalyzing}
                  onChange={(e) => {
                    const next = e.target.value as WhisperConfig['computeType']
                    setComputeType(next)
                    void persistPatch({ whisper: { computeType: next } })
                  }}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-400/60 focus:outline-none disabled:opacity-50"
                >
                  <option value="int8_float16">int8_float16</option>
                  <option value="int8">int8</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setGlossaryOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
              >
                <BookOpen className="h-3.5 w-3.5 text-amber-400" />
                Edit Glossary
              </button>

              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => void handleAnalyzeSpeech()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Analyzing...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    Analyze Speech
                  </>
                )}
              </button>
            </div>
          </div>

          {isAnalyzing && analyzeStatusMessage && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-200">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-400" />
              <span className="truncate">{analyzeStatusMessage}</span>
            </div>
          )}

          {analyzeError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-red-300">
                  Speech analysis failed
                </p>
                <p className="mt-0.5 break-words font-mono text-[11px] text-red-200/90">
                  {analyzeError}
                </p>
              </div>
            </div>
          )}

          {/* Dual Preview Toggle + Remotion Player */}
          <div className="flex flex-col items-center justify-center gap-3 py-1">
            <div className="inline-flex items-center rounded-xl border border-zinc-800 bg-zinc-900/70 p-1">
              <button
                type="button"
                onClick={() => handlePreviewModeChange('edited')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition',
                  previewMode === 'edited'
                    ? 'bg-amber-400 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200',
                )}
              >
                <Scissors className="h-3.5 w-3.5" />
                Edited Preview
              </button>
              <button
                type="button"
                onClick={() => handlePreviewModeChange('full')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition',
                  previewMode === 'full'
                    ? 'bg-amber-400 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200',
                )}
              >
                <Eye className="h-3.5 w-3.5" />
                Full Source Preview
              </button>
            </div>

            <div
              style={playerWrapperStyle}
              className="relative overflow-hidden rounded-xl border border-zinc-800 bg-black shadow-2xl"
            >
              <Player
                ref={playerRef}
                component={VideoComposition}
                inputProps={{
                  videoSrc,
                  cropOffsetX,
                  previewMode,
                  segments: timeline.segments,
                  activeCuts: timeline.activeCuts,
                  words: project.words,
                  cuts: project.cuts,
                  captions: project.captions,
                  video2Clips: project.videoClips.filter(
                    (c) => c.track === 'video2',
                  ),
                  visualOverlays: project.visualOverlays,
                  audioClips: project.audioClips,
                  sources: project.sources,
                  projectId: project.id,
                  isExport: false,
                }}
                durationInFrames={durationInFrames}
                fps={fps}
                compositionWidth={dims.width}
                compositionHeight={dims.height}
                controls
                style={{
                  width: '100%',
                  height: 'auto',
                  aspectRatio: `${dims.width} / ${dims.height}`,
                }}
              />
              <SafeZoneOverlay
                visible={project.captions.showSafeZone}
                aspectRatio={project.aspectRatio}
              />
            </div>
          </div>

          {/* 4-Track Interactive Timeline */}
          <FourTrackTimeline
            project={project}
            timeline={timeline}
            editedTimeline={editedTimeline}
            previewMode={previewMode}
            currentTimeSec={currentTimeSec}
            onSeekTimelineSec={handleSeekTimelineSec}
            onToggleCut={handleToggleCut}
            onDeleteManualCut={handleDeleteManualCut}
            onUpdateVideoClips={handleUpdateVideoClips}
            onUpdateVisualOverlays={handleUpdateVisualOverlays}
            onUpdateAudioClips={handleUpdateAudioClips}
            selectedTrackItem={selectedTrackItem}
            onSelectTrackItem={setSelectedTrackItem}
          />

          {/* Collapsible & Reorderable Main Workbars */}
          <div className="flex flex-col gap-3">
            {layout.mainOrder.map((panelId, index) => {
              const commonProps = {
                id: panelId,
                collapsed: layout.mainCollapsed[panelId],
                onToggleCollapse: toggleMainCollapse,
                onFocusOnly: focusMainPanel,
                canMoveUp: index > 0,
                canMoveDown: index < layout.mainOrder.length - 1,
                onMoveUp: (id: string) =>
                  updateLayout((prev) => ({
                    ...prev,
                    mainOrder: moveItemByOffset(
                      prev.mainOrder,
                      id as MainPanelId,
                      -1,
                    ),
                  })),
                onMoveDown: (id: string) =>
                  updateLayout((prev) => ({
                    ...prev,
                    mainOrder: moveItemByOffset(
                      prev.mainOrder,
                      id as MainPanelId,
                      1,
                    ),
                  })),
                isDragOver:
                  draggingPanel?.zone === 'main' && dragOverPanelId === panelId,
                onDragStart: (id: string, e: DragEvent<HTMLElement>) =>
                  handlePanelDragStart('main', id, e),
                onDragOver: (id: string, e: DragEvent<HTMLElement>) =>
                  handlePanelDragOver('main', id, e),
                onDrop: (id: string, e: DragEvent<HTMLElement>) =>
                  handlePanelDrop('main', id, e),
                onDragEnd: handlePanelDragEnd,
              }

              switch (panelId) {
                case 'transcript':
                  return (
                    <WorkspacePanel
                      key={panelId}
                      {...commonProps}
                      title="RTL Transcript"
                      icon={<MessageSquareText className="h-3.5 w-3.5" />}
                      badge={
                        project.words.length > 0
                          ? `${project.words.length}w`
                          : null
                      }
                    >
                      <TranscriptPanel
                        words={orderedTranscriptWords}
                        cuts={project.cuts}
                        currentTimeSec={unifiedPosition.sourceSec}
                        activeSourceId={unifiedPosition.sourceId}
                        isAnalyzing={isAnalyzing}
                        onSeekToWord={handleSeekToWord}
                        onUpdateWord={handleUpdateWord}
                        onToggleCut={handleToggleCut}
                        onToggleManualCutRange={handleToggleManualCutRange}
                        onAcceptAiFix={handleAcceptSpellingFix}
                        onRejectAiFix={handleRejectSpellingFix}
                      />
                    </WorkspacePanel>
                  )
                case 'sequence':
                  return (
                    <WorkspacePanel
                      key={panelId}
                      {...commonProps}
                      title="Video 1 Sequence"
                      icon={<ListVideo className="h-3.5 w-3.5" />}
                      badge={`${video1Clips.length} clip${video1Clips.length === 1 ? '' : 's'}`}
                    >
                      <VideoSequenceBar
                        clips={video1Clips.map((c) => c.clip)}
                        sources={project.sources}
                        rawAnalyses={rawAnalyses}
                        isAnalyzing={isAnalyzing}
                        analyzingSourceId={analyzingSourceId}
                        onMoveClip={handleMoveVideo1Clip}
                        onTrimClip={handleTrimVideo1Clip}
                        onRemoveClip={handleRemoveVideo1Clip}
                        onAnalyzeSource={(sourceId) =>
                          void handleAnalyzeSpeech({ sourceId })
                        }
                        onAnalyzeAll={() =>
                          void handleAnalyzeSpeech({ analyzeAll: true })
                        }
                      />
                    </WorkspacePanel>
                  )
                case 'ai-review':
                  return (
                    <WorkspacePanel
                      key={panelId}
                      {...commonProps}
                      title="AI Retakes & Spelling"
                      icon={<Sparkles className="h-3.5 w-3.5" />}
                      badge={
                        pendingRetakesCount + pendingFixesCount > 0
                          ? `${pendingRetakesCount + pendingFixesCount} pending`
                          : null
                      }
                    >
                      <AiReviewPanel
                        words={project.words}
                        cuts={project.cuts}
                        isReviewing={isReviewing}
                        reviewError={reviewError}
                        canUndo={undoStack.length > 0}
                        canRedo={redoStack.length > 0}
                        onRunReview={handleRunAiReview}
                        onAcceptRetake={handleAcceptRetake}
                        onRejectRetake={handleRejectRetake}
                        onAcceptAllRetakes={handleAcceptAllRetakes}
                        onAcceptSpellingFix={handleAcceptSpellingFix}
                        onRejectSpellingFix={handleRejectSpellingFix}
                        onAcceptAllSpellingFixes={handleAcceptAllSpellingFixes}
                        onRejectAllSpellingFixes={handleRejectAllSpellingFixes}
                        onSeekToSec={handleSeekToSec}
                        onUndo={handleUndo}
                        onRedo={handleRedo}
                      />
                    </WorkspacePanel>
                  )
                case 'ai-director':
                  return (
                    <WorkspacePanel
                      key={panelId}
                      {...commonProps}
                      title="AI Director & Chat"
                      icon={<Wand2 className="h-3.5 w-3.5" />}
                      badge={
                        pendingDirectorCount > 0
                          ? `${pendingDirectorCount} pending`
                          : null
                      }
                    >
                      <AiDirectorPanel
                        patch={directorPatch}
                        hasWords={project.words.length > 0}
                        isGenerating={isDirectorRunning}
                        error={directorError}
                        canUndo={undoStack.length > 0}
                        canRedo={redoStack.length > 0}
                        onAutoSuggest={() =>
                          void handleRunAiDirector('auto-suggest')
                        }
                        onSubmitPrompt={(prompt) =>
                          void handleRunAiDirector('prompt', prompt)
                        }
                        onAcceptOverlay={handleAcceptDirectorOverlay}
                        onRejectOverlay={handleRejectDirectorOverlay}
                        onAcceptCutPolish={handleAcceptDirectorCutPolish}
                        onRejectCutPolish={handleRejectDirectorCutPolish}
                        onAcceptSfxClip={handleAcceptDirectorSfx}
                        onRejectSfxClip={handleRejectDirectorSfx}
                        onAcceptAll={handleAcceptAllDirectorPatches}
                        onClearPatch={() => setDirectorPatch(null)}
                        onSeekToSec={handleSeekToSec}
                        onUndo={handleUndo}
                        onRedo={handleRedo}
                      />
                    </WorkspacePanel>
                  )
              }
            })}
          </div>
        </main>

        {/* Collapsible & Reorderable Inspector Sidebar */}
        <aside className="flex min-h-0 flex-col gap-3 border-t border-zinc-800/80 bg-zinc-900/30 p-4 lg:overflow-y-auto lg:border-t-0 lg:border-l">
          {/* Pinned Export Controls */}
          <ExportControls
            projectId={project.id}
            editedDurationSec={editedTimeline.totalDurationSec}
          />

          {layout.sidebarOrder.map((panelId, index) => {
            const commonProps = {
              id: panelId,
              collapsed: layout.sidebarCollapsed[panelId],
              onToggleCollapse: toggleSidebarCollapse,
              onFocusOnly: focusSidebarPanel,
              canMoveUp: index > 0,
              canMoveDown: index < layout.sidebarOrder.length - 1,
              onMoveUp: (id: string) =>
                updateLayout((prev) => ({
                  ...prev,
                  sidebarOrder: moveItemByOffset(
                    prev.sidebarOrder,
                    id as SidebarPanelId,
                    -1,
                  ),
                })),
              onMoveDown: (id: string) =>
                updateLayout((prev) => ({
                  ...prev,
                  sidebarOrder: moveItemByOffset(
                    prev.sidebarOrder,
                    id as SidebarPanelId,
                    1,
                  ),
                })),
              isDragOver:
                draggingPanel?.zone === 'sidebar' &&
                dragOverPanelId === panelId,
              onDragStart: (id: string, e: DragEvent<HTMLElement>) =>
                handlePanelDragStart('sidebar', id, e),
              onDragOver: (id: string, e: DragEvent<HTMLElement>) =>
                handlePanelDragOver('sidebar', id, e),
              onDrop: (id: string, e: DragEvent<HTMLElement>) =>
                handlePanelDrop('sidebar', id, e),
              onDragEnd: handlePanelDragEnd,
            }

            switch (panelId) {
              case 'silence':
                return (
                  <WorkspacePanel
                    key={panelId}
                    {...commonProps}
                    title="Silence Removal"
                    icon={<Scissors className="h-3.5 w-3.5" />}
                    badge={activeCutCount > 0 ? `${activeCutCount} cuts` : null}
                  >
                    <SilenceControls
                      settings={project.silenceSettings}
                      cuts={project.cuts}
                      hasSpeechIntervals={Object.values(rawAnalyses).some(
                        (a) => a.speechIntervals.length > 0,
                      )}
                      onChange={handleSilenceSettingsChange}
                    />
                  </WorkspacePanel>
                )
              case 'captions':
                return (
                  <WorkspacePanel
                    key={panelId}
                    {...commonProps}
                    title="Captions & Safe Zone"
                    icon={<Captions className="h-3.5 w-3.5" />}
                    badge={project.captions.enabled ? 'ON' : 'OFF'}
                  >
                    <CaptionControls
                      captions={project.captions}
                      onChange={(patch) => {
                        setProject((prev) => ({
                          ...prev,
                          captions: { ...prev.captions, ...patch },
                        }))
                        void persistPatch({ captions: patch })
                      }}
                    />
                  </WorkspacePanel>
                )
              case 'framing':
                return (
                  <WorkspacePanel
                    key={panelId}
                    {...commonProps}
                    title="Canvas & Framing"
                    icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
                    badge={project.aspectRatio}
                  >
                    <div className="space-y-4">
                      <div>
                        <span className="mb-2 block text-xs font-medium text-zinc-300">
                          Aspect Ratio
                        </span>
                        <div className="grid grid-cols-3 gap-2">
                          {(['9:16', '16:9', '1:1'] as const).map((ratio) => (
                            <button
                              key={ratio}
                              type="button"
                              onClick={() => handleAspectRatioChange(ratio)}
                              className={cn(
                                'rounded-lg border px-2.5 py-2 text-xs font-medium transition',
                                project.aspectRatio === ratio
                                  ? 'border-amber-400/70 bg-amber-400/10 text-amber-300'
                                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
                              )}
                            >
                              {ratio}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-3">
                        <div className="mb-2 flex items-center justify-between">
                          <label
                            htmlFor="crop-offset-x"
                            className="flex items-center gap-1.5 text-xs font-medium text-zinc-200"
                          >
                            <Crop className="h-3.5 w-3.5 text-amber-400" />
                            Horizontal Crop Offset
                          </label>
                          <span className="font-mono text-xs text-amber-300">
                            {cropOffsetX > 0
                              ? `+${cropOffsetX.toFixed(2)}`
                              : cropOffsetX.toFixed(2)}
                          </span>
                        </div>
                        <input
                          id="crop-offset-x"
                          type="range"
                          min={-1}
                          max={1}
                          step={0.01}
                          value={cropOffsetX}
                          onChange={(e) =>
                            handleCropChange(Number.parseFloat(e.target.value))
                          }
                          className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-zinc-800 accent-amber-400"
                        />
                        <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
                          <span>Left (-1.0)</span>
                          <button
                            type="button"
                            onClick={() => handleCropChange(0)}
                            className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-200"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Center
                          </button>
                          <span>Right (+1.0)</span>
                        </div>
                      </div>
                    </div>
                  </WorkspacePanel>
                )
              case 'overlays':
                return (
                  <WorkspacePanel
                    key={panelId}
                    {...commonProps}
                    title="Diagrams & Overlays"
                    icon={<LayoutTemplate className="h-3.5 w-3.5" />}
                    badge={
                      project.visualOverlays.length > 0
                        ? project.visualOverlays.length
                        : null
                    }
                    accentActive={selectedTrackItem?.track === 'visual'}
                  >
                    <OverlayInspector
                      projectId={project.id}
                      visualOverlays={project.visualOverlays}
                      selectedOverlayId={
                        selectedTrackItem?.track === 'visual'
                          ? selectedTrackItem.id
                          : null
                      }
                      onSelectOverlay={(id) =>
                        setSelectedTrackItem(id ? { track: 'visual', id } : null)
                      }
                      onAddOverlay={(item) => {
                        const next = [...project.visualOverlays, item]
                        handleUpdateVisualOverlays(next)
                        setSelectedTrackItem({ track: 'visual', id: item.id })
                      }}
                      onUpdateOverlay={(id, patch) => {
                        const next = project.visualOverlays.map((o) =>
                          o.id === id ? { ...o, ...patch } : o,
                        )
                        handleUpdateVisualOverlays(next)
                      }}
                      onDeleteOverlay={(id) => {
                        const next = project.visualOverlays.filter(
                          (o) => o.id !== id,
                        )
                        handleUpdateVisualOverlays(next)
                        if (selectedTrackItem?.id === id) {
                          setSelectedTrackItem(null)
                        }
                      }}
                      words={project.words}
                      editedSegments={editedTimeline.segments}
                      currentTimeSec={currentTimeSec}
                      sources={project.sources}
                      onSourceUploaded={(source) => {
                        setProject((prev) => ({
                          ...prev,
                          sources: prev.sources.some((s) => s.id === source.id)
                            ? prev.sources
                            : [...prev.sources, source],
                        }))
                      }}
                      onConvertPlaceholderToBroll={(overlay, source) => {
                        const newV2 = createVideo2Clip(
                          source,
                          overlay.timelineStartSec,
                        )
                        const nextClips = [...project.videoClips, newV2]
                        const nextOverlays = project.visualOverlays.filter(
                          (o) => o.id !== overlay.id,
                        )
                        setProject((prev) => ({
                          ...prev,
                          videoClips: nextClips,
                          visualOverlays: nextOverlays,
                        }))
                        void persistPatch({
                          videoClips: nextClips,
                          visualOverlays: nextOverlays,
                        })
                        setSelectedTrackItem({ track: 'video2', id: newV2.id })
                      }}
                    />
                  </WorkspacePanel>
                )
              case 'audio':
                return (
                  <WorkspacePanel
                    key={panelId}
                    {...commonProps}
                    title="Audio & SFX Mixing"
                    icon={<Volume2 className="h-3.5 w-3.5" />}
                    badge={
                      project.audioClips.length > 0
                        ? project.audioClips.length
                        : null
                    }
                    accentActive={selectedTrackItem?.track === 'audio'}
                  >
                    <AudioControls
                      projectId={project.id}
                      audioClips={project.audioClips}
                      sources={project.sources}
                      words={project.words}
                      editedSegments={editedTimeline.segments}
                      currentTimeSec={currentTimeSec}
                      selectedAudioId={
                        selectedTrackItem?.track === 'audio'
                          ? selectedTrackItem.id
                          : null
                      }
                      onSelectAudioId={(id) =>
                        setSelectedTrackItem(id ? { track: 'audio', id } : null)
                      }
                      onUpdateAudioClips={handleUpdateAudioClips}
                    />
                  </WorkspacePanel>
                )
              case 'cut-polish':
                return (
                  <WorkspacePanel
                    key={panelId}
                    {...commonProps}
                    title="Opt-In Cut Polish"
                    icon={<Sparkles className="h-3.5 w-3.5" />}
                  >
                    <CutPolishControls
                      cuts={project.cuts}
                      videoClips={project.videoClips}
                      sources={project.sources}
                      onUpdateCuts={(nextCuts) => {
                        setProject((prev) => ({ ...prev, cuts: nextCuts }))
                        void persistPatch({ cuts: nextCuts })
                      }}
                      onUpdateVideoClips={handleUpdateVideoClips}
                    />
                  </WorkspacePanel>
                )
              case 'video2':
                return (
                  <WorkspacePanel
                    key={panelId}
                    {...commonProps}
                    title="Video 2 Layer"
                    icon={<Layers className="h-3.5 w-3.5" />}
                    badge={video2Count > 0 ? video2Count : null}
                    accentActive={selectedTrackItem?.track === 'video2'}
                  >
                    {selectedTrackItem?.track === 'video2' ? (
                      <Video2Controls
                        clip={
                          project.videoClips.find(
                            (c) =>
                              c.id === selectedTrackItem.id &&
                              c.track === 'video2',
                          ) ?? null
                        }
                        source={
                          project.sources.find(
                            (s) =>
                              s.id ===
                              project.videoClips.find(
                                (c) => c.id === selectedTrackItem.id,
                              )?.sourceId,
                          ) ?? null
                        }
                        onUpdateClip={(clipId, patch) => {
                          const next = project.videoClips.map((c) =>
                            c.id === clipId ? { ...c, ...patch } : c,
                          )
                          handleUpdateVideoClips(next)
                        }}
                        onDeleteClip={(clipId) => {
                          const next = project.videoClips.filter(
                            (c) => c.id !== clipId,
                          )
                          handleUpdateVideoClips(next)
                          setSelectedTrackItem(null)
                        }}
                      />
                    ) : (
                      <p className="text-xs text-zinc-500">
                        Select a Video 2 clip on the timeline (or add one from
                        the Media Bin) to configure PiP, split-screen, or audio.
                      </p>
                    )}
                  </WorkspacePanel>
                )
              case 'media-bin':
                return (
                  <WorkspacePanel
                    key={panelId}
                    {...commonProps}
                    title="Media Bin & SFX"
                    icon={<FolderOpen className="h-3.5 w-3.5" />}
                    badge={project.sources.length}
                  >
                    <MediaBinPanel
                      projectId={project.id}
                      sources={project.sources}
                      rawAnalyses={rawAnalyses}
                      onAddToVideo1={handleAddToVideo1}
                      onAddToVideo2={(source) => {
                        const newV2 = createVideo2Clip(source, currentTimeSec)
                        const next = [...project.videoClips, newV2]
                        handleUpdateVideoClips(next)
                        setSelectedTrackItem({ track: 'video2', id: newV2.id })
                      }}
                      onProjectUpdated={setProject}
                    />
                  </WorkspacePanel>
                )
              case 'info':
                return (
                  <WorkspacePanel
                    key={panelId}
                    {...commonProps}
                    title="Source & Analysis Info"
                    icon={<Info className="h-3.5 w-3.5" />}
                  >
                    <div className="space-y-4">
                      <dl className="space-y-2 text-xs">
                        <div className="flex justify-between">
                          <dt className="text-zinc-500">Duration</dt>
                          <dd className="font-mono text-zinc-200">
                            {project.sourceVideo.durationSec > 0
                              ? `${formatDuration(project.sourceVideo.durationSec)} (${project.sourceVideo.durationSec.toFixed(1)}s)`
                              : 'Probing...'}
                          </dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-zinc-500">Source Size</dt>
                          <dd className="font-mono text-zinc-200">
                            {project.sourceVideo.width > 0
                              ? `${project.sourceVideo.width}×${project.sourceVideo.height}`
                              : 'Unknown'}
                          </dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-zinc-500">Frame Rate</dt>
                          <dd className="font-mono text-zinc-200">{fps} fps</dd>
                        </div>
                        <div className="pt-1">
                          <dt className="mb-1 text-zinc-500">Path</dt>
                          <dd className="break-all rounded bg-zinc-900 px-2 py-1.5 font-mono text-[11px] text-zinc-400">
                            {project.sourceVideo.path}
                          </dd>
                        </div>
                      </dl>

                      {primaryRawAnalysis && (
                        <dl className="space-y-2 border-t border-zinc-800/80 pt-3 text-xs">
                          <div className="flex justify-between">
                            <dt className="text-zinc-500">Analyzed Sources</dt>
                            <dd className="font-mono text-zinc-200">
                              {Object.keys(rawAnalyses).length}
                            </dd>
                          </div>
                          <div className="flex justify-between">
                            <dt className="text-zinc-500">Model</dt>
                            <dd className="font-mono text-zinc-200">
                              {primaryRawAnalysis.model}
                            </dd>
                          </div>
                          <div className="flex justify-between">
                            <dt className="text-zinc-500">Compute</dt>
                            <dd className="font-mono text-zinc-200">
                              {primaryRawAnalysis.computeType}
                            </dd>
                          </div>
                          <div className="flex justify-between">
                            <dt className="text-zinc-500">Words</dt>
                            <dd className="font-mono text-zinc-200">
                              {project.words.length}
                            </dd>
                          </div>
                        </dl>
                      )}
                    </div>
                  </WorkspacePanel>
                )
            }
          })}
        </aside>
      </div>

      <GlossaryModal
        open={glossaryOpen}
        onClose={() => setGlossaryOpen(false)}
      />
    </div>
  )
}
