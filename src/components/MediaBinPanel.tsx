import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Music,
  Play,
  Plus,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react'
import type { MediaSource, Project, RawAnalysis } from '~/lib/schema'
import { cn, formatDuration } from '~/lib/utils'

interface GlobalSfxItem {
  id: string
  name: string
  label: string
  durationSec: number
  sizeBytes: number
}

interface MediaBinPanelProps {
  projectId: string
  sources: MediaSource[]
  rawAnalyses?: Record<string, RawAnalysis>
  onAddToVideo1?: (source: MediaSource) => void
  onAddToVideo2?: (source: MediaSource) => void
  onProjectUpdated: (project: Project) => void
}

export function MediaBinPanel({
  projectId,
  sources,
  rawAnalyses,
  onAddToVideo1,
  onAddToVideo2,
  onProjectUpdated,
}: MediaBinPanelProps) {
  const [activeTab, setActiveTab] = useState<'media' | 'sfx'>('media')
  const [isDragging, setIsDragging] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [previewSourceId, setPreviewSourceId] = useState<string | null>(null)

  const [sfxItems, setSfxItems] = useState<GlobalSfxItem[]>([])
  const [sfxLoading, setSfxLoading] = useState(false)
  const [sfxError, setSfxError] = useState<string | null>(null)
  const [playingAudioKey, setPlayingAudioKey] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    let cancelled = false
    setSfxLoading(true)
    fetch('/api/sfx')
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load SFX library')
        return (await res.json()) as { sfx: GlobalSfxItem[] }
      })
      .then((data) => {
        if (!cancelled) {
          setSfxItems(data.sfx)
          setSfxError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSfxError(err instanceof Error ? err.message : 'Failed to load SFX')
        }
      })
      .finally(() => {
        if (!cancelled) setSfxLoading(false)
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

  function stopAudioPreview() {
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.currentTime = 0
      audioRef.current = null
    }
    setPlayingAudioKey(null)
  }

  function toggleAudioPreview(key: string, url: string) {
    if (playingAudioKey === key) {
      stopAudioPreview()
      return
    }
    stopAudioPreview()
    const audio = new Audio(url)
    audioRef.current = audio
    setPlayingAudioKey(key)
    audio.onended = () => {
      setPlayingAudioKey(null)
      audioRef.current = null
    }
    audio.onerror = () => {
      setPlayingAudioKey(null)
      audioRef.current = null
    }
    void audio.play().catch(() => {
      setPlayingAudioKey(null)
      audioRef.current = null
    })
  }

  async function uploadFiles(files: FileList | File[]) {
    const fileList = Array.from(files)
    if (fileList.length === 0) return

    setIsUploading(true)
    setUploadError(null)

    try {
      for (const file of fileList) {
        const formData = new FormData()
        formData.append('file', file)
        const res = await fetch(`/api/projects/${projectId}/media`, {
          method: 'POST',
          body: formData,
        })
        const data = (await res.json()) as {
          project?: Project
          error?: string
        }
        if (!res.ok || !data.project) {
          throw new Error(data.error ?? `Failed to upload ${file.name}`)
        }
        onProjectUpdated(data.project)
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Failed to upload media file',
      )
    } finally {
      setIsUploading(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  async function handleRemoveSource(sourceId: string) {
    setRemovingId(sourceId)
    setUploadError(null)
    if (previewSourceId === sourceId) {
      setPreviewSourceId(null)
    }
    if (playingAudioKey === `source:${sourceId}`) {
      stopAudioPreview()
    }
    try {
      const res = await fetch(`/api/projects/${projectId}/media/${sourceId}`, {
        method: 'DELETE',
      })
      if (res.ok) {
        const data = (await res.json()) as { project: Project }
        onProjectUpdated(data.project)
      }
    } finally {
      setRemovingId(null)
    }
  }

  const previewSource = sources.find((s) => s.id === previewSourceId) ?? null

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Media Bin
          </h3>
        </div>

        <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setActiveTab('media')}
            className={cn(
              'rounded-md px-2 py-1 font-medium transition',
              activeTab === 'media'
                ? 'bg-amber-400 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-200',
            )}
          >
            Project ({sources.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sfx')}
            className={cn(
              'rounded-md px-2 py-1 font-medium transition',
              activeTab === 'sfx'
                ? 'bg-amber-400 text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-200',
            )}
          >
            Global SFX ({sfxItems.length})
          </button>
        </div>
      </div>

      {activeTab === 'media' ? (
        <div className="space-y-3">
          {/* Drag-and-drop Upload Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setIsDragging(false)
              if (e.dataTransfer.files.length > 0) {
                void uploadFiles(e.dataTransfer.files)
              }
            }}
            onClick={() => !isUploading && fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
                e.preventDefault()
                fileInputRef.current?.click()
              }
            }}
            className={cn(
              'flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 py-3 text-center transition',
              isDragging
                ? 'border-amber-400 bg-amber-400/10'
                : 'border-zinc-700 bg-zinc-900/50 hover:border-zinc-600 hover:bg-zinc-900',
              isUploading && 'pointer-events-none opacity-60',
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="video/*,image/*,audio/*"
              onChange={(e) => {
                if (e.target.files) {
                  void uploadFiles(e.target.files)
                }
              }}
              className="hidden"
            />
            {isUploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                <span className="text-[11px] font-medium text-zinc-300">
                  Uploading media...
                </span>
              </>
            ) : (
              <>
                <Upload className="h-4 w-4 text-amber-400" />
                <span className="text-[11px] font-medium text-zinc-300">
                  Drop video, image, or audio here
                </span>
                <span className="text-[10px] text-zinc-500">
                  or click to browse
                </span>
              </>
            )}
          </div>

          {uploadError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
              <span className="break-words">{uploadError}</span>
            </div>
          )}

          {/* Sources List */}
          <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
            {sources.map((source) => {
              const isPrimary = source.id === 'src-1'
              const isAudioPlaying = playingAudioKey === `source:${source.id}`
              const isPreviewing = previewSourceId === source.id
              const mediaUrl = `/api/projects/${projectId}/media/${source.id}`

              return (
                <div
                  key={source.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-zinc-900/70 px-2.5 py-2"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase',
                        source.kind === 'video' &&
                          'bg-sky-500/15 text-sky-300',
                        source.kind === 'image' &&
                          'bg-emerald-500/15 text-emerald-300',
                        source.kind === 'audio' &&
                          'bg-purple-500/15 text-purple-300',
                      )}
                    >
                      {source.kind === 'video' && <Film className="h-2.5 w-2.5" />}
                      {source.kind === 'image' && (
                        <ImageIcon className="h-2.5 w-2.5" />
                      )}
                      {source.kind === 'audio' && (
                        <Music className="h-2.5 w-2.5" />
                      )}
                      {source.kind}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-zinc-200">
                        {source.label}
                      </p>
                      <p className="font-mono text-[10px] text-zinc-500">
                        {source.durationSec > 0
                          ? formatDuration(source.durationSec)
                          : source.kind === 'image'
                            ? 'Image'
                            : '0:00'}
                        {source.width > 0 && source.height > 0
                          ? ` · ${source.width}×${source.height}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                    {source.kind === 'video' && onAddToVideo1 && (
                      <button
                        type="button"
                        title="Add to Video 1"
                        onClick={() => onAddToVideo1(source)}
                        className={cn(
                          'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition',
                          rawAnalyses?.[source.id]
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                            : 'border-amber-400/40 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20',
                        )}
                      >
                        <Plus className="h-2.5 w-2.5" />
                        Add to Video 1
                      </button>
                    )}

                    {source.kind === 'video' && onAddToVideo2 && (
                      <button
                        type="button"
                        title="Add to Video 2"
                        onClick={() => onAddToVideo2(source)}
                        className="inline-flex items-center gap-1 rounded border border-sky-400/40 bg-sky-400/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 transition hover:bg-sky-400/20"
                      >
                        <Plus className="h-2.5 w-2.5" />
                        Add to Video 2
                      </button>
                    )}

                    {source.kind === 'audio' ? (
                      <button
                        type="button"
                        title={isAudioPlaying ? 'Stop' : 'Play audio'}
                        onClick={() =>
                          toggleAudioPreview(`source:${source.id}`, mediaUrl)
                        }
                        className="rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-amber-300"
                      >
                        {isAudioPlaying ? (
                          <Square className="h-3.5 w-3.5 fill-current text-amber-400" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        title={isPreviewing ? 'Hide preview' : 'Preview'}
                        onClick={() =>
                          setPreviewSourceId(isPreviewing ? null : source.id)
                        }
                        className={cn(
                          'rounded px-1.5 py-0.5 text-[10px] font-medium transition',
                          isPreviewing
                            ? 'bg-amber-400/20 text-amber-300'
                            : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200',
                        )}
                      >
                        {isPreviewing ? 'Hide' : 'View'}
                      </button>
                    )}

                    {!isPrimary && (
                      <button
                        type="button"
                        title="Remove from Media Bin"
                        disabled={removingId === source.id}
                        onClick={() => void handleRemoveSource(source.id)}
                        className="rounded p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-red-400 disabled:opacity-50"
                      >
                        {removingId === source.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {previewSource && (
            <div className="overflow-hidden rounded-lg border border-zinc-800 bg-black">
              {previewSource.kind === 'image' ? (
                <img
                  src={`/api/projects/${projectId}/media/${previewSource.id}`}
                  alt={previewSource.label}
                  className="max-h-44 w-full object-contain"
                />
              ) : (
                <video
                  src={`/api/projects/${projectId}/media/${previewSource.id}`}
                  controls
                  className="max-h-44 w-full"
                />
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {sfxLoading ? (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-zinc-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              Loading SFX library...
            </div>
          ) : sfxError ? (
            <p className="text-xs text-red-300">{sfxError}</p>
          ) : sfxItems.length === 0 ? (
            <p className="py-3 text-center text-xs text-zinc-500">
              No SFX files found in <code className="text-zinc-400">assets/sfx/</code>
            </p>
          ) : (
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
              {sfxItems.map((item) => {
                const isPlaying = playingAudioKey === `sfx:${item.name}`
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      toggleAudioPreview(
                        `sfx:${item.name}`,
                        `/api/sfx/${encodeURIComponent(item.name)}`,
                      )
                    }
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition',
                      isPlaying
                        ? 'border-amber-400/60 bg-amber-400/10'
                        : 'border-zinc-800/90 bg-zinc-900/70 hover:border-zinc-700',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Volume2
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          isPlaying ? 'text-amber-400' : 'text-zinc-400',
                        )}
                      />
                      <span className="truncate text-xs font-medium capitalize text-zinc-200">
                        {item.label}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-[10px] text-zinc-500">
                        {item.durationSec > 0
                          ? `${item.durationSec.toFixed(2)}s`
                          : item.name}
                      </span>
                      {isPlaying ? (
                        <Square className="h-3 w-3 fill-current text-amber-400" />
                      ) : (
                        <Play className="h-3 w-3 text-zinc-400" />
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
