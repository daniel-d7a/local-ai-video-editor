import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
  Code2,
  GitBranch,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react'
import {
  DIAGRAM_TEMPLATES,
  getDefaultDiagramProps,
} from '~/components/diagrams'
import type {
  ArchitectureConnection,
  ArchitectureNode,
} from '~/components/diagrams/ArchitectureBoxes'
import type { FlowchartStep } from '~/components/diagrams/Flowchart'
import { findNearestWordAnchor, resolveAnchoredTime } from '~/lib/anchoring'
import type { TimelineSegment } from '~/lib/cuts'
import type {
  DiagramTemplateId,
  EntranceAnimation,
  JsonValue,
  MediaSource,
  OverlayLayout,
  VisualOverlayItem,
  WordTimestamp,
} from '~/lib/schema'
import { cn } from '~/lib/utils'

export interface SfxAssetOption {
  id: string
  label: string
  path?: string
}

export interface OverlayInspectorProps {
  projectId: string
  visualOverlays: VisualOverlayItem[]
  selectedOverlayId: string | null
  onSelectOverlay: (id: string | null) => void
  onAddOverlay: (item: VisualOverlayItem) => void
  onUpdateOverlay: (id: string, patch: Partial<VisualOverlayItem>) => void
  onDeleteOverlay: (id: string) => void
  words: WordTimestamp[]
  editedSegments: TimelineSegment[]
  currentTimeSec: number
  sources: MediaSource[]
  onSourceUploaded?: (source: MediaSource) => void
  onConvertPlaceholderToBroll?: (
    overlay: VisualOverlayItem,
    source: MediaSource,
  ) => void
  sfxAssets?: SfxAssetOption[]
}

const LAYOUT_OPTIONS: Array<{ value: OverlayLayout; label: string }> = [
  { value: 'full-screen', label: 'Full Screen' },
  { value: 'top-half-split', label: 'Top Half Split' },
  { value: 'floating-card', label: 'Floating Card' },
]

const ANIMATION_OPTIONS: Array<{ value: EntranceAnimation; label: string }> = [
  { value: 'pop', label: 'Pop' },
  { value: 'slide', label: 'Slide' },
  { value: 'fade', label: 'Fade' },
  { value: 'none', label: 'None' },
]

function getTemplateIcon(template: DiagramTemplateId) {
  switch (template) {
    case 'architecture':
      return LayoutGrid
    case 'flowchart':
      return GitBranch
    case 'code-typing':
      return Code2
    case 'callout':
    default:
      return Sparkles
  }
}

function createOverlayId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
  }
  return `${prefix}-${Date.now().toString(36)}`
}

export function OverlayInspector({
  projectId,
  visualOverlays,
  selectedOverlayId,
  onSelectOverlay,
  onAddOverlay,
  onUpdateOverlay,
  onDeleteOverlay,
  words,
  editedSegments,
  currentTimeSec,
  sources,
  onSourceUploaded,
  onConvertPlaceholderToBroll,
  sfxAssets,
}: OverlayInspectorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [showRawJson, setShowRawJson] = useState(false)
  const [rawJsonDraft, setRawJsonDraft] = useState('')
  const [rawJsonError, setRawJsonError] = useState<string | null>(null)
  const [fetchedSfx, setFetchedSfx] = useState<SfxAssetOption[]>([])

  useEffect(() => {
    if (sfxAssets) return
    let cancelled = false
    fetch('/api/sfx')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { sfx?: Array<{ name?: string; id?: string; path?: string }> } | null) => {
        if (cancelled || !data?.sfx) return
        setFetchedSfx(
          data.sfx.map((item) => ({
            id: item.id ?? item.name ?? item.path ?? '',
            label: item.name ?? item.id ?? 'SFX',
            path: item.path,
          })),
        )
      })
      .catch(() => {
        // Ignore optional SFX fetch failure
      })
    return () => {
      cancelled = true
    }
  }, [sfxAssets])

  const availableSfx = sfxAssets ?? fetchedSfx

  const selectedOverlay = useMemo(
    () => visualOverlays.find((o) => o.id === selectedOverlayId) ?? null,
    [visualOverlays, selectedOverlayId],
  )

  useEffect(() => {
    if (selectedOverlay?.kind === 'diagram' && selectedOverlay.diagram) {
      setRawJsonDraft(JSON.stringify(selectedOverlay.diagram.props, null, 2))
      setRawJsonError(null)
    } else {
      setRawJsonDraft('')
      setRawJsonError(null)
    }
  }, [selectedOverlay?.id, selectedOverlay?.diagram?.template])

  const totalDurationSec = useMemo(() => {
    if (editedSegments.length === 0) return Math.max(60, currentTimeSec + 10)
    return editedSegments[editedSegments.length - 1].timelineEndSec
  }, [editedSegments, currentTimeSec])

  const buildAnchoredTiming = () => {
    const safeStart = Math.max(0, Number(currentTimeSec.toFixed(3)))
    const anchor = findNearestWordAnchor(
      safeStart,
      safeStart,
      words,
      editedSegments,
    )
    return {
      timelineStartSec: safeStart,
      anchorWordId: anchor?.anchorWordId,
      anchorOffsetSec: anchor?.anchorOffsetSec,
    }
  }

  const handleInsertDiagram = (template: DiagramTemplateId) => {
    const timing = buildAnchoredTiming()
    const item: VisualOverlayItem = {
      id: createOverlayId('overlay'),
      kind: 'diagram',
      ...timing,
      durationSec: 3.5,
      layout: 'top-half-split',
      positionY: 0.35,
      scale: 1,
      animation: 'pop',
      diagram: {
        template,
        props: getDefaultDiagramProps(template),
      },
    }
    onAddOverlay(item)
    onSelectOverlay(item.id)
  }

  const handleInsertPlaceholder = () => {
    const timing = buildAnchoredTiming()
    const item: VisualOverlayItem = {
      id: createOverlayId('placeholder'),
      kind: 'placeholder',
      ...timing,
      durationSec: 3,
      layout: 'floating-card',
      positionY: 0.35,
      scale: 1,
      animation: 'pop',
      placeholder: {
        prompt: 'أضف صورة أو لقطة توضيحية هنا',
        suggestedKind: 'image',
      },
    }
    onAddOverlay(item)
    onSelectOverlay(item.id)
  }

  const imageSources = useMemo(
    () => sources.filter((s) => s.kind === 'image'),
    [sources],
  )
  const videoSources = useMemo(
    () => sources.filter((s) => s.kind === 'video'),
    [sources],
  )

  const replacePlaceholderWithImage = (sourceId: string) => {
    if (!selectedOverlay) return
    onUpdateOverlay(selectedOverlay.id, {
      kind: 'image',
      mediaSourceId: sourceId,
      placeholder: undefined,
    })
  }

  const handleUploadAndReplace = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !selectedOverlay) return

    setUploading(true)
    setUploadError(null)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const res = await fetch(`/api/projects/${projectId}/media`, {
        method: 'POST',
        body: formData,
      })
      const data = (await res.json()) as {
        source?: MediaSource
        error?: string
      }
      if (!res.ok || !data.source) {
        throw new Error(data.error ?? 'Upload failed')
      }
      onSourceUploaded?.(data.source)
      if (data.source.kind === 'image') {
        replacePlaceholderWithImage(data.source.id)
      } else if (data.source.kind === 'video' && onConvertPlaceholderToBroll) {
        onConvertPlaceholderToBroll(selectedOverlay, data.source)
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  const updateDiagramProps = (nextProps: Record<string, JsonValue>) => {
    if (!selectedOverlay || !selectedOverlay.diagram) return
    onUpdateOverlay(selectedOverlay.id, {
      diagram: {
        template: selectedOverlay.diagram.template,
        props: nextProps,
      },
    })
    setRawJsonDraft(JSON.stringify(nextProps, null, 2))
    setRawJsonError(null)
  }

  const handleApplyRawJson = () => {
    if (!selectedOverlay || !selectedOverlay.diagram) return
    try {
      const parsed = JSON.parse(rawJsonDraft) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setRawJsonError('Props must be a JSON object')
        return
      }
      updateDiagramProps(parsed as Record<string, JsonValue>)
      setRawJsonError(null)
    } catch (err) {
      setRawJsonError(err instanceof Error ? err.message : 'Invalid JSON')
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-sky-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            Visual Overlays & Diagrams
          </h2>
        </div>
        <span className="rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-400">
          {visualOverlays.length}
        </span>
      </div>

      {/* Quick-insert bar */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-zinc-400">
            Quick Insert at {currentTimeSec.toFixed(1)}s
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {DIAGRAM_TEMPLATES.map((tpl) => {
            const Icon = getTemplateIcon(tpl.id)
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleInsertDiagram(tpl.id)}
                className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-2 text-left text-xs font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-900"
              >
                <Icon
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: tpl.accentColor }}
                />
                <span className="truncate">{tpl.label}</span>
              </button>
            )
          })}
        </div>
        <button
          type="button"
          onClick={handleInsertPlaceholder}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-amber-400/50 bg-amber-400/5 px-3 py-2 text-xs font-medium text-amber-300 transition hover:border-amber-400 hover:bg-amber-400/10"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Placeholder
        </button>
      </div>

      {/* Existing Overlays Selector */}
      {visualOverlays.length > 0 && (
        <div className="space-y-1.5 border-t border-zinc-800/80 pt-3">
          <span className="block text-[11px] font-medium text-zinc-400">
            Overlays on Track
          </span>
          <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
            {visualOverlays.map((item) => {
              const resolved = resolveAnchoredTime(
                item,
                words,
                editedSegments,
                totalDurationSec,
              )
              const isSelected = item.id === selectedOverlayId
              const title =
                item.kind === 'diagram'
                  ? item.diagram?.template ?? 'diagram'
                  : item.kind === 'placeholder'
                    ? item.placeholder?.prompt || 'Placeholder'
                    : sources.find((s) => s.id === item.mediaSourceId)?.label ??
                      'Image'

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectOverlay(item.id)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition',
                    isSelected
                      ? 'border-sky-400/70 bg-sky-400/10 text-sky-200'
                      : 'border-zinc-800/80 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700',
                  )}
                >
                  <span className="truncate font-medium">{title}</span>
                  <span className="shrink-0 text-[10px] text-zinc-500">
                    {resolved.startSec.toFixed(1)}s–{resolved.endSec.toFixed(1)}s
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Selected Overlay Inspector */}
      {selectedOverlay ? (
        <div className="space-y-4 border-t border-zinc-800/80 pt-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-200">
              Selected:{' '}
              <span className="text-sky-300">
                {selectedOverlay.kind === 'diagram'
                  ? selectedOverlay.diagram?.template
                  : selectedOverlay.kind}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onDeleteOverlay(selectedOverlay.id)}
              className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20"
            >
              <Trash2 className="h-3 w-3" />
              Delete
            </button>
          </div>

          {/* Layout Mode */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-zinc-400">
              Layout Mode
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {LAYOUT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    onUpdateOverlay(selectedOverlay.id, { layout: opt.value })
                  }
                  className={cn(
                    'rounded-lg border px-2 py-1.5 text-[11px] font-medium transition',
                    selectedOverlay.layout === opt.value
                      ? 'border-sky-400/70 bg-sky-400/15 text-sky-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Animation */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-zinc-400">
              Entrance Animation
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {ANIMATION_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    onUpdateOverlay(selectedOverlay.id, { animation: opt.value })
                  }
                  className={cn(
                    'rounded-lg border px-2 py-1.5 text-[11px] font-medium transition',
                    selectedOverlay.animation === opt.value
                      ? 'border-amber-400/70 bg-amber-400/15 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Floating Card Position & Scale */}
          {selectedOverlay.layout === 'floating-card' && (
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-2.5">
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Position Y</span>
                  <span>
                    {Math.round((selectedOverlay.positionY ?? 0.35) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={0.9}
                  step={0.01}
                  value={selectedOverlay.positionY ?? 0.35}
                  onChange={(e) =>
                    onUpdateOverlay(selectedOverlay.id, {
                      positionY: Number(e.target.value),
                    })
                  }
                  className="w-full accent-sky-400"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>Scale</span>
                  <span>{(selectedOverlay.scale ?? 1).toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.4}
                  step={0.05}
                  value={selectedOverlay.scale ?? 1}
                  onChange={(e) =>
                    onUpdateOverlay(selectedOverlay.id, {
                      scale: Number(e.target.value),
                    })
                  }
                  className="w-full accent-sky-400"
                />
              </div>
            </div>
          )}

          {/* Duration & SFX */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-zinc-400">
                Duration (sec)
              </label>
              <input
                type="number"
                min={0.5}
                max={30}
                step={0.1}
                value={selectedOverlay.durationSec}
                onChange={(e) => {
                  const val = Number(e.target.value)
                  if (Number.isFinite(val) && val > 0) {
                    onUpdateOverlay(selectedOverlay.id, { durationSec: val })
                  }
                }}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-sky-400 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="flex items-center gap-1 text-[11px] font-medium text-zinc-400">
                <Volume2 className="h-3 w-3" />
                Pop-in SFX
              </label>
              <select
                value={selectedOverlay.sfxAssetId ?? ''}
                onChange={(e) =>
                  onUpdateOverlay(selectedOverlay.id, {
                    sfxAssetId: e.target.value || undefined,
                  })
                }
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 focus:border-sky-400 focus:outline-none"
              >
                <option value="">None</option>
                {availableSfx.map((sfx) => (
                  <option key={sfx.id} value={sfx.id}>
                    {sfx.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Placeholder Replacement UI */}
          {selectedOverlay.kind === 'placeholder' && (
            <div className="space-y-3 rounded-xl border border-dashed border-amber-400/50 bg-amber-400/5 p-3">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-amber-200">
                  Placeholder Prompt
                </label>
                <input
                  type="text"
                  dir="auto"
                  value={selectedOverlay.placeholder?.prompt ?? ''}
                  onChange={(e) =>
                    onUpdateOverlay(selectedOverlay.id, {
                      placeholder: {
                        prompt: e.target.value,
                        suggestedKind:
                          selectedOverlay.placeholder?.suggestedKind ?? 'image',
                      },
                    })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-amber-300">
                    Replace from Media Bin / Upload
                  </span>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-400/60 bg-amber-400/15 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition hover:bg-amber-400/25 disabled:opacity-50"
                  >
                    <Upload className="h-3 w-3" />
                    {uploading ? 'Uploading...' : 'Upload Image'}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*"
                    className="hidden"
                    onChange={handleUploadAndReplace}
                  />
                </div>

                {uploadError && (
                  <p className="text-[11px] text-rose-400">{uploadError}</p>
                )}

                {imageSources.length > 0 ? (
                  <div className="grid max-h-28 grid-cols-1 gap-1 overflow-y-auto">
                    {imageSources.map((src) => (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => replacePlaceholderWithImage(src.id)}
                        className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-left text-xs text-zinc-200 transition hover:border-amber-400/60 hover:text-amber-200"
                      >
                        <ImageIcon className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span className="truncate">{src.label}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-zinc-400">
                    No images in Media Bin yet — click Upload Image above.
                  </p>
                )}

                {onConvertPlaceholderToBroll && videoSources.length > 0 && (
                  <div className="space-y-1 border-t border-zinc-800/70 pt-2">
                    <span className="block text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                      Or Convert to Video 2 B-Roll
                    </span>
                    <div className="grid max-h-24 grid-cols-1 gap-1 overflow-y-auto">
                      {videoSources.map((src) => (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() =>
                            onConvertPlaceholderToBroll(selectedOverlay, src)
                          }
                          className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-left text-[11px] text-zinc-300 transition hover:border-sky-400/60"
                        >
                          <span className="truncate">{src.label}</span>
                          <span className="text-[10px] text-sky-400">
                            Use as B-Roll
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Diagram Props Editor */}
          {selectedOverlay.kind === 'diagram' && selectedOverlay.diagram && (
            <div className="space-y-3 border-t border-zinc-800/80 pt-3">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-zinc-400">
                  Diagram Template & Props
                </label>
                <button
                  type="button"
                  onClick={() => setShowRawJson((v) => !v)}
                  className="text-[11px] font-medium text-sky-400 hover:underline"
                >
                  {showRawJson ? 'Form Editor' : 'Raw JSON'}
                </button>
              </div>

              <select
                value={selectedOverlay.diagram.template}
                onChange={(e) => {
                  const nextTemplate = e.target.value as DiagramTemplateId
                  onUpdateOverlay(selectedOverlay.id, {
                    diagram: {
                      template: nextTemplate,
                      props: getDefaultDiagramProps(nextTemplate),
                    },
                  })
                }}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-sky-400 focus:outline-none"
              >
                {DIAGRAM_TEMPLATES.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.label}
                  </option>
                ))}
              </select>

              {showRawJson ? (
                <div className="space-y-2">
                  <textarea
                    rows={8}
                    dir="ltr"
                    value={rawJsonDraft}
                    onChange={(e) => setRawJsonDraft(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-100 focus:border-sky-400 focus:outline-none"
                  />
                  {rawJsonError && (
                    <p className="text-[11px] text-rose-400">{rawJsonError}</p>
                  )}
                  <button
                    type="button"
                    onClick={handleApplyRawJson}
                    className="w-full rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-500/30"
                  >
                    Apply JSON
                  </button>
                </div>
              ) : (
                <DiagramPropsForm
                  template={selectedOverlay.diagram.template}
                  props={selectedOverlay.diagram.props}
                  onChange={updateDiagramProps}
                />
              )}
            </div>
          )}
        </div>
      ) : (
        <p className="border-t border-zinc-800/80 pt-3 text-xs text-zinc-500">
          Select an overlay from the timeline or list above, or insert a new
          diagram/placeholder at the playhead.
        </p>
      )}
    </section>
  )
}

function DiagramPropsForm({
  template,
  props,
  onChange,
}: {
  template: DiagramTemplateId
  props: Record<string, JsonValue>
  onChange: (nextProps: Record<string, JsonValue>) => void
}) {
  if (template === 'callout') {
    const stat = typeof props.stat === 'string' ? props.stat : ''
    const label = typeof props.label === 'string' ? props.label : ''
    const subtext = typeof props.subtext === 'string' ? props.subtext : ''
    const accentColor =
      typeof props.accentColor === 'string' ? props.accentColor : '#f59e0b'

    return (
      <div className="space-y-2">
        <input
          type="text"
          dir="auto"
          placeholder="Stat (e.g. 10x)"
          value={stat}
          onChange={(e) => onChange({ ...props, stat: e.target.value })}
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
        />
        <input
          type="text"
          dir="auto"
          placeholder="Main label"
          value={label}
          onChange={(e) => onChange({ ...props, label: e.target.value })}
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
        />
        <input
          type="text"
          dir="auto"
          placeholder="Subtext (optional)"
          value={subtext}
          onChange={(e) => onChange({ ...props, subtext: e.target.value })}
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-zinc-400">Accent Color</span>
          <input
            type="color"
            value={accentColor}
            onChange={(e) => onChange({ ...props, accentColor: e.target.value })}
            className="h-7 w-12 cursor-pointer rounded border border-zinc-700 bg-transparent"
          />
        </div>
      </div>
    )
  }

  if (template === 'code-typing') {
    const title = typeof props.title === 'string' ? props.title : ''
    const language = typeof props.language === 'string' ? props.language : ''
    const code = typeof props.code === 'string' ? props.code : ''

    return (
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            dir="auto"
            placeholder="Title"
            value={title}
            onChange={(e) => onChange({ ...props, title: e.target.value })}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
          />
          <input
            type="text"
            dir="ltr"
            placeholder="Language (e.g. ts)"
            value={language}
            onChange={(e) => onChange({ ...props, language: e.target.value })}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
          />
        </div>
        <textarea
          rows={5}
          dir="ltr"
          placeholder="Code snippet..."
          value={code}
          onChange={(e) => onChange({ ...props, code: e.target.value })}
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-100"
        />
      </div>
    )
  }

  if (template === 'flowchart') {
    const title = typeof props.title === 'string' ? props.title : ''
    const direction = props.direction === 'horizontal' ? 'horizontal' : 'vertical'
    const steps = Array.isArray(props.steps)
      ? (props.steps as FlowchartStep[])
      : []

    return (
      <div className="space-y-2.5">
        <input
          type="text"
          dir="auto"
          placeholder="Flowchart title"
          value={title}
          onChange={(e) => onChange({ ...props, title: e.target.value })}
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
        />
        <select
          value={direction}
          onChange={(e) => onChange({ ...props, direction: e.target.value })}
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
        >
          <option value="vertical">Vertical</option>
          <option value="horizontal">Horizontal</option>
        </select>

        <div className="space-y-1.5">
          {steps.map((step, idx) => (
            <div
              key={idx}
              className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-zinc-400">
                  Step {idx + 1}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...props,
                      steps: steps.filter((_, i) => i !== idx) as unknown as JsonValue,
                    })
                  }
                  className="text-[10px] text-rose-400 hover:underline"
                >
                  Remove
                </button>
              </div>
              <input
                type="text"
                dir="auto"
                placeholder="Step label"
                value={step.label ?? ''}
                onChange={(e) => {
                  const next = steps.map((s, i) =>
                    i === idx ? { ...s, label: e.target.value } : s,
                  )
                  onChange({ ...props, steps: next as unknown as JsonValue })
                }}
                className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
              />
              <input
                type="text"
                dir="auto"
                placeholder="Detail (optional)"
                value={step.detail ?? ''}
                onChange={(e) => {
                  const next = steps.map((s, i) =>
                    i === idx ? { ...s, detail: e.target.value } : s,
                  )
                  onChange({ ...props, steps: next as unknown as JsonValue })
                }}
                className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300"
              />
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              onChange({
                ...props,
                steps: [
                  ...steps,
                  { label: `Step ${steps.length + 1}`, detail: '' },
                ] as unknown as JsonValue,
              })
            }
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-[11px] font-medium text-zinc-300 hover:border-zinc-700"
          >
            + Add Step
          </button>
        </div>
      </div>
    )
  }

  // 'architecture'
  const title = typeof props.title === 'string' ? props.title : ''
  const nodes = Array.isArray(props.nodes)
    ? (props.nodes as ArchitectureNode[])
    : []
  const connections = Array.isArray(props.connections)
    ? (props.connections as ArchitectureConnection[])
    : []

  return (
    <div className="space-y-2.5">
      <input
        type="text"
        dir="auto"
        placeholder="Architecture title"
        value={title}
        onChange={(e) => onChange({ ...props, title: e.target.value })}
        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
      />

      <div className="space-y-1.5">
        <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          Nodes
        </span>
        {nodes.map((node, idx) => (
          <div
            key={node.id || idx}
            className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] text-sky-400">
                {node.id}
              </span>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...props,
                    nodes: nodes.filter((_, i) => i !== idx) as unknown as JsonValue,
                  })
                }
                className="text-[10px] text-rose-400 hover:underline"
              >
                Remove
              </button>
            </div>
            <input
              type="text"
              dir="auto"
              placeholder="Label"
              value={node.label ?? ''}
              onChange={(e) => {
                const next = nodes.map((n, i) =>
                  i === idx ? { ...n, label: e.target.value } : n,
                )
                onChange({ ...props, nodes: next as unknown as JsonValue })
              }}
              className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
            />
            <input
              type="text"
              dir="auto"
              placeholder="Sublabel (optional)"
              value={node.sublabel ?? ''}
              onChange={(e) => {
                const next = nodes.map((n, i) =>
                  i === idx ? { ...n, sublabel: e.target.value } : n,
                )
                onChange({ ...props, nodes: next as unknown as JsonValue })
              }}
              className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300"
            />
          </div>
        ))}
        <button
          type="button"
          onClick={() => {
            const nextId = `node-${nodes.length + 1}`
            onChange({
              ...props,
              nodes: [
                ...nodes,
                { id: nextId, label: `Service ${nodes.length + 1}`, sublabel: '' },
              ] as unknown as JsonValue,
            })
          }}
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-[11px] font-medium text-zinc-300 hover:border-zinc-700"
        >
          + Add Node
        </button>
      </div>

      <div className="space-y-1.5">
        <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          Connections
        </span>
        {connections.map((conn, idx) => (
          <div
            key={idx}
            className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-zinc-950/70 p-1.5"
          >
            <input
              type="text"
              dir="ltr"
              placeholder="from id"
              value={conn.from}
              onChange={(e) => {
                const next = connections.map((c, i) =>
                  i === idx ? { ...c, from: e.target.value } : c,
                )
                onChange({ ...props, connections: next as unknown as JsonValue })
              }}
              className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1 text-[11px] text-zinc-100"
            />
            <input
              type="text"
              dir="ltr"
              placeholder="to id"
              value={conn.to}
              onChange={(e) => {
                const next = connections.map((c, i) =>
                  i === idx ? { ...c, to: e.target.value } : c,
                )
                onChange({ ...props, connections: next as unknown as JsonValue })
              }}
              className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1 text-[11px] text-zinc-100"
            />
            <div className="flex gap-1">
              <input
                type="text"
                dir="auto"
                placeholder="label"
                value={conn.label ?? ''}
                onChange={(e) => {
                  const next = connections.map((c, i) =>
                    i === idx ? { ...c, label: e.target.value } : c,
                  )
                  onChange({
                    ...props,
                    connections: next as unknown as JsonValue,
                  })
                }}
                className="w-full rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1 text-[11px] text-zinc-100"
              />
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...props,
                    connections: connections.filter(
                      (_, i) => i !== idx,
                    ) as unknown as JsonValue,
                  })
                }
                className="px-1 text-[10px] text-rose-400"
              >
                ×
              </button>
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={() => {
            const firstId = nodes[0]?.id ?? 'node-1'
            const secondId = nodes[1]?.id ?? firstId
            onChange({
              ...props,
              connections: [
                ...connections,
                { from: firstId, to: secondId, label: '' },
              ] as unknown as JsonValue,
            })
          }}
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 text-[11px] font-medium text-zinc-300 hover:border-zinc-700"
        >
          + Add Connection
        </button>
      </div>
    </div>
  )
}
