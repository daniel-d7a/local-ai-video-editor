import { useRef, useState, type DragEvent, type FormEvent } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import {
  Film,
  FolderOpen,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  Square,
  ArrowRight,
  Clock,
  Upload,
  X,
} from 'lucide-react'
import { listProjects } from '~/lib/project-store'
import {
  ASPECT_RATIO_DIMENSIONS,
  type AspectRatio,
  type Project,
} from '~/lib/schema'
import { cn, formatDuration } from '~/lib/utils'

const fetchProjects = createServerFn({ method: 'GET' }).handler(async () => {
  return await listProjects()
})

export const Route = createFileRoute('/')({
  loader: async () => {
    const projects = await fetchProjects()
    return { projects }
  },
  component: HomePage,
})

const ASPECT_OPTIONS: Array<{
  value: AspectRatio
  label: string
  dims: string
  icon: typeof RectangleVertical
}> = [
  {
    value: '9:16',
    label: 'Portrait',
    dims: '1080 × 1920',
    icon: RectangleVertical,
  },
  {
    value: '16:9',
    label: 'Landscape',
    dims: '1920 × 1080',
    icon: RectangleHorizontal,
  },
  {
    value: '1:1',
    label: 'Square',
    dims: '1080 × 1080',
    icon: Square,
  },
]

function HomePage() {
  const { projects: initialProjects } = Route.useLoaderData()
  const navigate = useNavigate()

  const [projects, setProjects] = useState<Project[]>(initialProjects)
  const [name, setName] = useState('')
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16')
  const [videoFile, setVideoFile] = useState<File | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  function handleSelectFile(file: File | null) {
    if (!file) return
    setVideoFile(file)
    setError(null)
    if (!name.trim()) {
      const base = file.name.replace(/\.[^/.]+$/, '')
      if (base) setName(base)
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setIsDragging(false)
    const dropped = e.dataTransfer.files?.[0] ?? null
    handleSelectFile(dropped)
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!videoFile) {
      setError('Please select a video file')
      return
    }
    setError(null)
    setSubmitting(true)

    try {
      const formData = new FormData()
      formData.append('name', name)
      formData.append('aspectRatio', aspectRatio)
      formData.append('videoFile', videoFile)

      const res = await fetch('/api/projects', {
        method: 'POST',
        body: formData,
      })
      const data = (await res.json()) as {
        project?: Project
        error?: string
      }

      if (!res.ok || !data.project) {
        setError(data.error ?? 'Failed to create project')
        return
      }

      setProjects((prev) => [data.project!, ...prev])
      await navigate({
        to: '/projects/$id',
        params: { id: data.project.id },
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-400/15 text-amber-400 ring-1 ring-amber-400/30">
              <Film className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-zinc-100">
                Local AI Video Editor
              </h1>
              <p className="text-xs text-zinc-400">
                GPU-accelerated local cuts, captions &amp; Remotion canvas
              </p>
            </div>
          </div>
          <span className="rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs text-zinc-400">
            {projects.length} {projects.length === 1 ? 'project' : 'projects'}
          </span>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-8 px-6 py-8 lg:grid-cols-[420px_1fr]">
        {/* Create Project Card */}
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-6 shadow-xl">
          <div className="mb-5 flex items-center gap-2">
            <Plus className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-200">
              New Project
            </h2>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="project-name"
                className="mb-1.5 block text-xs font-medium text-zinc-300"
              >
                Project Name
              </label>
              <input
                id="project-name"
                type="text"
                required
                placeholder="e.g. Launch Reel #1"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-400/60 focus:outline-none focus:ring-1 focus:ring-amber-400/40"
              />
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-medium text-zinc-300">
                Aspect Ratio
              </span>
              <div className="grid grid-cols-3 gap-2">
                {ASPECT_OPTIONS.map((opt) => {
                  const Icon = opt.icon
                  const selected = aspectRatio === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setAspectRatio(opt.value)}
                      className={cn(
                        'flex flex-col items-center gap-1 rounded-lg border px-2 py-2.5 text-center transition',
                        selected
                          ? 'border-amber-400/70 bg-amber-400/10 text-amber-300'
                          : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="text-xs font-semibold">{opt.value}</span>
                      <span className="text-[10px] opacity-75">{opt.dims}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="video-file"
                className="mb-1.5 block text-xs font-medium text-zinc-300"
              >
                Video File
              </label>
              <input
                ref={fileInputRef}
                id="video-file"
                type="file"
                accept="video/*,.mp4,.mov,.mkv,.webm"
                onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    fileInputRef.current?.click()
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault()
                  setIsDragging(true)
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed px-4 py-5 text-center transition',
                  isDragging
                    ? 'border-amber-400 bg-amber-400/10'
                    : videoFile
                      ? 'border-emerald-500/40 bg-emerald-500/5'
                      : 'border-zinc-700 bg-zinc-950/70 hover:border-zinc-500',
                )}
              >
                {videoFile ? (
                  <div className="flex w-full items-center justify-between gap-2 text-left">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-zinc-100">
                        {videoFile.name}
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        {(videoFile.size / (1024 * 1024)).toFixed(1)} MB · Click to change
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setVideoFile(null)
                        if (fileInputRef.current) fileInputRef.current.value = ''
                      }}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                      aria-label="Clear selected file"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <>
                    <Upload className="mb-2 h-5 w-5 text-amber-400" />
                    <p className="text-xs font-medium text-zinc-200">
                      Click to choose a video file or drag &amp; drop
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      MP4, MOV, MKV, or WebM
                    </p>
                  </>
                )}
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? 'Creating Project...' : 'Create & Open Editor'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </section>

        {/* Existing Projects List */}
        <section>
          <div className="mb-4 flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-zinc-400" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
              Existing Projects
            </h2>
          </div>

          {projects.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-16 text-center">
              <Film className="mb-3 h-8 w-8 text-zinc-600" />
              <p className="text-sm font-medium text-zinc-300">
                No projects yet
              </p>
              <p className="mt-1 max-w-sm text-xs text-zinc-500">
                Create a project on the left by pointing to a local MP4, MOV, or
                MKV file on your machine.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {projects.map((project) => {
                const dims = ASPECT_RATIO_DIMENSIONS[project.aspectRatio]
                return (
                  <Link
                    key={project.id}
                    to="/projects/$id"
                    params={{ id: project.id }}
                    className="group flex flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 transition hover:border-amber-400/50 hover:bg-zinc-900"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-medium text-zinc-100 group-hover:text-amber-300">
                          {project.name}
                        </h3>
                        <span className="shrink-0 rounded bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-300">
                          {project.aspectRatio}
                        </span>
                      </div>
                      <p className="mt-1 truncate font-mono text-[11px] text-zinc-500">
                        {project.sourceVideo.path}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-zinc-800/80 pt-3 text-[11px] text-zinc-400">
                      <span>
                        {dims.width}×{dims.height}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {project.sourceVideo.durationSec > 0
                          ? formatDuration(project.sourceVideo.durationSec)
                          : 'Ready'}
                      </span>
                    </div>
                  </Link>
                )
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
