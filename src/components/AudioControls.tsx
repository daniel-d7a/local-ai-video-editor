import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Anchor,
  Music,
  Play,
  Plus,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { findNearestWordAnchor } from '~/lib/anchoring'
import type { TimelineSegment } from '~/lib/cuts'
import type { AudioTrackItem, MediaSource, WordTimestamp } from '~/lib/schema'
import { cn, formatDuration } from '~/lib/utils'

interface GlobalSfxItem {
  id: string
  name: string
  label: string
  durationSec: number
  sizeBytes: number
}

export interface AudioControlsProps {
  projectId: string
  audioClips: AudioTrackItem[]
  sources: MediaSource[]
  words: WordTimestamp[]
  editedSegments: TimelineSegment[]
  currentTimeSec: number
  selectedAudioId?: string | null
  onSelectAudioId?: (audioId: string | null) => void
  onUpdateAudioClips: (audioClips: AudioTrackItem[]) => void
}

function roundMs(sec: number): number {
  return Math.round(sec * 1000) / 1000
}

export function AudioControls({
  projectId,
  audioClips,
  sources,
  words,
  editedSegments,
  currentTimeSec,
  selectedAudioId,
  onSelectAudioId,
  onUpdateAudioClips,
}: AudioControlsProps) {
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(
    null,
  )
  const [sfxItems, setSfxItems] = useState<GlobalSfxItem[]>([])
  const [sfxLoading, setSfxLoading] = useState(false)
  const [playingKey, setPlayingKey] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const audioSources = useMemo(
    () => sources.filter((s) => s.kind === 'audio'),
    [sources],
  )

  const effectiveSelectedId =
    selectedAudioId !== undefined ? selectedAudioId : internalSelectedId

  const selectedClip = useMemo(() => {
    if (audioClips.length === 0) return null
    if (effectiveSelectedId) {
      const found = audioClips.find((c) => c.id === effectiveSelectedId)
      if (found) return found
    }
    return audioClips[0]
  }, [audioClips, effectiveSelectedId])

  useEffect(() => {
    let cancelled = false
    setSfxLoading(true)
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
        // Ignore SFX fetch errors
      })
      .finally(() => {
        if (!cancelled) {
          setSfxLoading(false)
        }
      })

    return () => {
      cancelled = true
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current = null
      }
    }
  }, [])

  function selectClip(id: string | null) {
    setInternalSelectedId(id)
    onSelectAudioId?.(id)
  }

  function togglePreview(key: string, url: string) {
    if (playingKey === key) {
      audioRef.current?.pause()
      audioRef.current = null
      setPlayingKey(null)
      return
    }
    audioRef.current?.pause()
    const audio = new Audio(url)
    audioRef.current = audio
    setPlayingKey(key)
    audio.onended = () => {
      setPlayingKey(null)
      audioRef.current = null
    }
    audio.onerror = () => {
      setPlayingKey(null)
      audioRef.current = null
    }
    void audio.play().catch(() => {
      setPlayingKey(null)
      audioRef.current = null
    })
  }

  function insertAudioClip({
    assetPath,
    label,
    durationSec,
  }: {
    assetPath: string
    label: string
    durationSec: number
  }) {
    const anchor = findNearestWordAnchor(
      currentTimeSec,
      currentTimeSec,
      words,
      editedSegments,
    )
    const newClip: AudioTrackItem = {
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      assetPath,
      label,
      ...(anchor
        ? {
            anchorWordId: anchor.anchorWordId,
            anchorOffsetSec: anchor.anchorOffsetSec,
          }
        : {}),
      timelineStartSec: Math.max(0, roundMs(currentTimeSec)),
      durationSec: durationSec > 0 ? roundMs(durationSec) : 1.5,
      volume: 0.8,
      fadeInSec: 0,
      fadeOutSec: 0,
      autoDuck: false,
      muted: false,
    }
    onUpdateAudioClips([...audioClips, newClip])
    selectClip(newClip.id)
  }

  function updateSelectedClip(patch: Partial<AudioTrackItem>) {
    if (!selectedClip) return
    onUpdateAudioClips(
      audioClips.map((c) => (c.id === selectedClip.id ? { ...c, ...patch } : c)),
    )
  }

  function handleToggleSolo() {
    if (!selectedClip) return
    const othersMuted = audioClips
      .filter((c) => c.id !== selectedClip.id)
      .every((c) => c.muted)

    if (othersMuted && !selectedClip.muted && audioClips.length > 1) {
      // Unmute all
      onUpdateAudioClips(audioClips.map((c) => ({ ...c, muted: false })))
    } else {
      // Mute all except selectedClip
      onUpdateAudioClips(
        audioClips.map((c) => ({
          ...c,
          muted: c.id !== selectedClip.id,
        })),
      )
    }
  }

  function handleDeleteSelected() {
    if (!selectedClip) return
    const next = audioClips.filter((c) => c.id !== selectedClip.id)
    onUpdateAudioClips(next)
    selectClip(next[0]?.id ?? null)
  }

  const isSoloed =
    Boolean(selectedClip) &&
    audioClips.length > 1 &&
    !selectedClip!.muted &&
    audioClips
      .filter((c) => c.id !== selectedClip!.id)
      .every((c) => c.muted)

  return (
    <div className="space-y-4">
      {/* Quick-add: Global SFX Library */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Volume2 className="h-3.5 w-3.5 text-purple-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Global SFX Library
            </h3>
          </div>
          <span className="font-mono text-[10px] text-zinc-500">
            @ {formatDuration(currentTimeSec)}
          </span>
        </div>

        {sfxLoading ? (
          <p className="text-xs text-zinc-500">Loading SFX…</p>
        ) : sfxItems.length === 0 ? (
          <p className="text-xs text-zinc-500">
            No SFX files in <code className="text-zinc-400">assets/sfx/</code>
          </p>
        ) : (
          <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto pr-0.5">
            {sfxItems.map((sfx) => {
              const sfxUrl = `/api/sfx/${encodeURIComponent(sfx.name)}`
              const isPlaying = playingKey === `sfx:${sfx.name}`
              return (
                <div
                  key={sfx.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-zinc-900/70 px-2.5 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => togglePreview(`sfx:${sfx.name}`, sfxUrl)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    title="Preview SFX"
                  >
                    {isPlaying ? (
                      <Square className="h-3 w-3 shrink-0 fill-current text-amber-400" />
                    ) : (
                      <Play className="h-3 w-3 shrink-0 text-zinc-400" />
                    )}
                    <span className="truncate text-xs font-medium capitalize text-zinc-200">
                      {sfx.label}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                      {sfx.durationSec > 0 ? `${sfx.durationSec.toFixed(1)}s` : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      insertAudioClip({
                        assetPath: sfxUrl,
                        label: sfx.label,
                        durationSec: sfx.durationSec,
                      })
                    }
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-purple-500/40 bg-purple-500/15 px-2 py-1 text-[11px] font-medium text-purple-200 transition hover:bg-purple-500/25"
                  >
                    <Plus className="h-3 w-3" />
                    Add
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Quick-add: Project Audio Sources */}
      {audioSources.length > 0 && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
          <div className="mb-2.5 flex items-center gap-1.5">
            <Music className="h-3.5 w-3.5 text-purple-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Project Audio Sources
            </h3>
          </div>
          <div className="max-h-32 space-y-1.5 overflow-y-auto pr-0.5">
            {audioSources.map((src) => {
              const srcUrl = `/api/projects/${projectId}/media/${src.id}`
              const isPlaying = playingKey === `src:${src.id}`
              return (
                <div
                  key={src.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-zinc-900/70 px-2.5 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => togglePreview(`src:${src.id}`, srcUrl)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    {isPlaying ? (
                      <Square className="h-3 w-3 shrink-0 fill-current text-amber-400" />
                    ) : (
                      <Play className="h-3 w-3 shrink-0 text-zinc-400" />
                    )}
                    <span className="truncate text-xs font-medium text-zinc-200">
                      {src.label}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                      {src.durationSec > 0 ? formatDuration(src.durationSec) : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      insertAudioClip({
                        assetPath: srcUrl,
                        label: src.label,
                        durationSec: src.durationSec,
                      })
                    }
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-purple-500/40 bg-purple-500/15 px-2 py-1 text-[11px] font-medium text-purple-200 transition hover:bg-purple-500/25"
                  >
                    <Plus className="h-3 w-3" />
                    Add
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Selected Audio / SFX Clip Inspector */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Music className="h-3.5 w-3.5 text-purple-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Audio / SFX Inspector
            </h3>
          </div>
          {selectedClip && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20"
            >
              <Trash2 className="h-3 w-3" />
              Delete
            </button>
          )}
        </div>

        {audioClips.length > 1 && (
          <div className="mb-3">
            <label className="mb-1 block text-[11px] font-medium text-zinc-400">
              Active Clip ({audioClips.length})
            </label>
            <select
              value={selectedClip?.id ?? ''}
              onChange={(e) => selectClip(e.target.value || null)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-purple-500"
            >
              {audioClips.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({formatDuration(c.timelineStartSec)})
                </option>
              ))}
            </select>
          </div>
        )}

        {!selectedClip ? (
          <p className="text-xs text-zinc-500">
            Select an Audio / SFX clip on the timeline or add one above to
            configure volume, fades, mute/solo, and auto-ducking.
          </p>
        ) : (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-2.5 py-2">
              <span className="truncate text-xs font-medium text-zinc-200">
                {selectedClip.label}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                <Anchor className="h-2.5 w-2.5" />
                {selectedClip.anchorWordId ? 'Anchored' : 'Fixed'}
              </span>
            </div>

            {/* Volume 0% - 150% */}
            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="text-zinc-400">Volume</span>
                <span className="font-mono text-zinc-200">
                  {Math.round(selectedClip.volume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={selectedClip.volume}
                onChange={(e) =>
                  updateSelectedClip({
                    volume: Math.max(0, Math.min(1.5, Number(e.target.value))),
                  })
                }
                className="w-full accent-purple-400"
              />
            </div>

            {/* Fade In / Fade Out */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">
                  Fade In (s)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  step={0.05}
                  value={selectedClip.fadeInSec}
                  onChange={(e) => {
                    const val = Number(e.target.value)
                    if (Number.isFinite(val)) {
                      updateSelectedClip({ fadeInSec: Math.max(0, roundMs(val)) })
                    }
                  }}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-200 outline-none focus:border-purple-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">
                  Fade Out (s)
                </label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  step={0.05}
                  value={selectedClip.fadeOutSec}
                  onChange={(e) => {
                    const val = Number(e.target.value)
                    if (Number.isFinite(val)) {
                      updateSelectedClip({
                        fadeOutSec: Math.max(0, roundMs(val)),
                      })
                    }
                  }}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-200 outline-none focus:border-purple-500"
                />
              </div>
            </div>

            {/* Mute / Solo / Auto-Duck toggles */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() =>
                  updateSelectedClip({ muted: !selectedClip.muted })
                }
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition',
                  selectedClip.muted
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700',
                )}
              >
                {selectedClip.muted ? (
                  <VolumeX className="h-3.5 w-3.5" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
                Mute
              </button>

              <button
                type="button"
                onClick={handleToggleSolo}
                disabled={audioClips.length <= 1}
                className={cn(
                  'inline-flex items-center justify-center rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-40',
                  isSoloed
                    ? 'border-amber-400/60 bg-amber-400/15 text-amber-200'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700',
                )}
              >
                Solo
              </button>

              <button
                type="button"
                onClick={() =>
                  updateSelectedClip({ autoDuck: !selectedClip.autoDuck })
                }
                className={cn(
                  'inline-flex items-center justify-center rounded-lg border px-2.5 py-1.5 text-xs font-medium transition',
                  selectedClip.autoDuck
                    ? 'border-purple-400/60 bg-purple-400/15 text-purple-200'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700',
                )}
                title="Automatically lower volume to 30% during speech"
              >
                Auto-Duck
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
