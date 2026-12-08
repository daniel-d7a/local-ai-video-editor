import { useEffect, useMemo, useRef, useState } from 'react'
import { Play, Scissors, Sparkles, Square, Volume2, ZoomIn } from 'lucide-react'
import type {
  CutSegment,
  CutZoomPreset,
  MediaSource,
  VideoClip,
} from '~/lib/schema'
import { cn, formatDuration } from '~/lib/utils'

interface GlobalSfxItem {
  id: string
  name: string
  label: string
  durationSec: number
  sizeBytes: number
}

export interface CutPolishControlsProps {
  cuts: CutSegment[]
  videoClips: VideoClip[]
  sources?: MediaSource[]
  selectedTargetId?: string | null
  onSelectTargetId?: (targetId: string | null) => void
  onUpdateCuts: (cuts: CutSegment[]) => void
  onUpdateVideoClips: (videoClips: VideoClip[]) => void
}

type PolishTarget =
  | { kind: 'cut'; cut: CutSegment }
  | { kind: 'clip'; clip: VideoClip }

const ZOOM_OPTIONS: Array<{ value: CutZoomPreset; label: string }> = [
  { value: 'none', label: 'None' },
  { value: '1.1x', label: '1.1×' },
  { value: '1.15x', label: '1.15×' },
]

function getCutReasonLabel(reason: CutSegment['reason']): string {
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

export function CutPolishControls({
  cuts,
  videoClips,
  sources = [],
  selectedTargetId,
  onSelectTargetId,
  onUpdateCuts,
  onUpdateVideoClips,
}: CutPolishControlsProps) {
  const [internalTargetId, setInternalTargetId] = useState<string | null>(null)
  const [sfxItems, setSfxItems] = useState<GlobalSfxItem[]>([])
  const [isPlayingSfx, setIsPlayingSfx] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const video1Clips = useMemo(
    () =>
      videoClips
        .filter((c) => c.track === 'video1')
        .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)),
    [videoClips],
  )

  const targets = useMemo<PolishTarget[]>(() => {
    const items: PolishTarget[] = []
    for (const cut of cuts) {
      items.push({ kind: 'cut', cut })
    }
    for (const clip of video1Clips) {
      items.push({ kind: 'clip', clip })
    }
    return items
  }, [cuts, video1Clips])

  const effectiveTargetId =
    selectedTargetId !== undefined ? selectedTargetId : internalTargetId

  const activeTarget = useMemo<PolishTarget | null>(() => {
    if (targets.length === 0) return null
    if (effectiveTargetId) {
      const found = targets.find((t) =>
        t.kind === 'cut'
          ? `cut:${t.cut.id}` === effectiveTargetId ||
            t.cut.id === effectiveTargetId
          : `clip:${t.clip.id}` === effectiveTargetId ||
            t.clip.id === effectiveTargetId,
      )
      if (found) return found
    }
    return targets[0]
  }, [targets, effectiveTargetId])

  useEffect(() => {
    let cancelled = false
    fetch('/api/sfx')
      .then(async (res) => {
        if (!res.ok) return { sfx: [] as GlobalSfxItem[] }
        return (await res.json()) as { sfx: GlobalSfxItem[] }
      })
      .then((data) => {
        if (!cancelled) {
          setSfxItems(data.sfx ?? [])
        }
      })
      .catch(() => {
        // Ignore SFX fetch failures; dropdown still supports None
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current = null
      }
    }
  }, [])

  function stopSfxPreview() {
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.currentTime = 0
      audioRef.current = null
    }
    setIsPlayingSfx(false)
  }

  function toggleSfxPreview(sfxName: string) {
    if (isPlayingSfx) {
      stopSfxPreview()
      return
    }
    stopSfxPreview()
    const audio = new Audio(`/api/sfx/${encodeURIComponent(sfxName)}`)
    audioRef.current = audio
    setIsPlayingSfx(true)
    audio.onended = () => {
      setIsPlayingSfx(false)
      audioRef.current = null
    }
    audio.onerror = () => {
      setIsPlayingSfx(false)
      audioRef.current = null
    }
    void audio.play().catch(() => {
      setIsPlayingSfx(false)
      audioRef.current = null
    })
  }

  function selectTarget(key: string) {
    if (onSelectTargetId) {
      onSelectTargetId(key)
    } else {
      setInternalTargetId(key)
    }
  }

  function updateTargetPolish(patch: {
    zoomPreset?: CutZoomPreset
    cutSfxAssetId?: string
  }) {
    if (!activeTarget) return
    if (activeTarget.kind === 'cut') {
      const targetId = activeTarget.cut.id
      onUpdateCuts(
        cuts.map((c) => (c.id === targetId ? { ...c, ...patch } : c)),
      )
    } else {
      const targetId = activeTarget.clip.id
      onUpdateVideoClips(
        videoClips.map((c) => (c.id === targetId ? { ...c, ...patch } : c)),
      )
    }
  }

  const currentZoom: CutZoomPreset =
    activeTarget?.kind === 'cut'
      ? (activeTarget.cut.zoomPreset ?? 'none')
      : activeTarget?.kind === 'clip'
        ? (activeTarget.clip.zoomPreset ?? 'none')
        : 'none'

  const currentSfx =
    activeTarget?.kind === 'cut'
      ? (activeTarget.cut.cutSfxAssetId ?? '')
      : activeTarget?.kind === 'clip'
        ? (activeTarget.clip.cutSfxAssetId ?? '')
        : ''

  const activeTargetKey =
    activeTarget?.kind === 'cut'
      ? `cut:${activeTarget.cut.id}`
      : activeTarget?.kind === 'clip'
        ? `clip:${activeTarget.clip.id}`
        : ''

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Per-Cut Polish (Opt-In)
          </h3>
        </div>
        <span className="rounded-full bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
          Default: None
        </span>
      </div>

      {targets.length === 0 ? (
        <p className="text-xs text-zinc-500">
          No cuts or Video 1 segments available yet.
        </p>
      ) : (
        <div className="space-y-3">
          {/* Cut / Video 1 Segment Selector */}
          <div className="space-y-1">
            <label
              htmlFor="polish-target-select"
              className="flex items-center gap-1 text-[11px] font-medium text-zinc-400"
            >
              <Scissors className="h-3 w-3 text-zinc-500" />
              Cut boundary or Video 1 segment
            </label>
            <select
              id="polish-target-select"
              value={activeTargetKey}
              onChange={(e) => selectTarget(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-400/60 focus:outline-none"
            >
              {cuts.length > 0 && (
                <optgroup label="Cuts (applies to next kept segment)">
                  {cuts.map((cut) => {
                    const hasZoom = cut.zoomPreset && cut.zoomPreset !== 'none'
                    const hasSfx = Boolean(cut.cutSfxAssetId)
                    const badge = [
                      hasZoom ? cut.zoomPreset : null,
                      hasSfx ? '♪' : null,
                    ]
                      .filter(Boolean)
                      .join(' ')
                    const statusTag =
                      cut.status === 'active' && cut.enabled ? '' : ' [off]'
                    return (
                      <option key={`cut:${cut.id}`} value={`cut:${cut.id}`}>
                        {getCutReasonLabel(cut.reason)} ·{' '}
                        {formatDuration(cut.start)}–{formatDuration(cut.end)}
                        {statusTag}
                        {badge ? ` (${badge})` : ''}
                      </option>
                    )
                  })}
                </optgroup>
              )}
              {video1Clips.length > 0 && (
                <optgroup label="Video 1 Segments">
                  {video1Clips.map((clip, idx) => {
                    const srcLabel =
                      sources.find((s) => s.id === clip.sourceId)?.label ??
                      `Clip ${idx + 1}`
                    const hasZoom =
                      clip.zoomPreset && clip.zoomPreset !== 'none'
                    const hasSfx = Boolean(clip.cutSfxAssetId)
                    const badge = [
                      hasZoom ? clip.zoomPreset : null,
                      hasSfx ? '♪' : null,
                    ]
                      .filter(Boolean)
                      .join(' ')
                    return (
                      <option key={`clip:${clip.id}`} value={`clip:${clip.id}`}>
                        V1: {srcLabel} ({formatDuration(clip.sourceStartSec)}–
                        {formatDuration(clip.sourceEndSec)})
                        {badge ? ` (${badge})` : ''}
                      </option>
                    )
                  })}
                </optgroup>
              )}
            </select>
          </div>

          {/* Punch-In Zoom Preset */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1 text-[11px] font-medium text-zinc-400">
              <ZoomIn className="h-3 w-3 text-zinc-500" />
              Punch-In Zoom
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {ZOOM_OPTIONS.map((opt) => {
                const isSelected = currentZoom === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      updateTargetPolish({ zoomPreset: opt.value })
                    }
                    className={cn(
                      'rounded-lg border px-2 py-1.5 text-xs font-medium transition',
                      isSelected
                        ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
                    )}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Cut Transition SFX */}
          <div className="space-y-1.5">
            <label
              htmlFor="polish-sfx-select"
              className="flex items-center gap-1 text-[11px] font-medium text-zinc-400"
            >
              <Volume2 className="h-3 w-3 text-zinc-500" />
              Cut SFX
            </label>
            <div className="flex items-center gap-1.5">
              <select
                id="polish-sfx-select"
                value={currentSfx}
                onChange={(e) => {
                  const val = e.target.value
                  stopSfxPreview()
                  updateTargetPolish({
                    cutSfxAssetId: val ? val : undefined,
                  })
                }}
                className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-400/60 focus:outline-none"
              >
                <option value="">None</option>
                {sfxItems.map((item) => (
                  <option key={item.id} value={item.name}>
                    {item.label} ({item.name})
                  </option>
                ))}
              </select>
              {currentSfx && (
                <button
                  type="button"
                  onClick={() => toggleSfxPreview(currentSfx)}
                  title={isPlayingSfx ? 'Stop SFX preview' : 'Preview SFX'}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 transition hover:border-amber-400/50 hover:text-amber-300"
                >
                  {isPlayingSfx ? (
                    <Square className="h-3 w-3 fill-current text-amber-400" />
                  ) : (
                    <Play className="h-3 w-3" />
                  )}
                </button>
              )}
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-zinc-500">
            Silence cuts never auto-zoom. Opt in on a cut boundary to punch-in
            and play SFX at the start of the following kept segment.
          </p>
        </div>
      )}
    </div>
  )
}
