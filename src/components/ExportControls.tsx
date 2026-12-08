import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Download, Loader2, AlertCircle } from 'lucide-react'
import type { ExportJobStatus } from '~/lib/export'

export interface ExportControlsProps {
  projectId: string
  editedDurationSec: number
}

interface ExportJobResponse {
  jobId: string
  projectId: string
  status: ExportJobStatus
  progress: number
  outputPath?: string
  durationMs?: number
  error?: string
}

export function ExportControls({
  projectId,
  editedDurationSec,
}: ExportControlsProps) {
  const [jobId, setJobId] = useState<string | null>(null)
  const [status, setStatus] = useState<ExportJobStatus | 'idle'>('idle')
  const [progress, setProgress] = useState(0)
  const [outputPath, setOutputPath] = useState<string | null>(null)
  const [durationMs, setDurationMs] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const isExporting = status === 'bundling' || status === 'rendering'

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!jobId || !isExporting) {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current)
        pollTimerRef.current = null
      }
      return
    }

    const pollStatus = async () => {
      try {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/export?jobId=${encodeURIComponent(jobId)}`,
        )
        if (!res.ok) {
          const payload = (await res.json().catch(() => ({}))) as {
            error?: string
          }
          throw new Error(payload.error || 'Failed to poll export status')
        }
        const job = (await res.json()) as ExportJobResponse
        setStatus(job.status)
        setProgress(job.progress ?? 0)
        if (job.outputPath) {
          setOutputPath(job.outputPath)
        }
        if (typeof job.durationMs === 'number') {
          setDurationMs(job.durationMs)
        }
        if (job.status === 'error') {
          setError(job.error || 'Export failed')
        }
      } catch (err) {
        setStatus('error')
        setError(
          err instanceof Error ? err.message : 'Failed to check export status',
        )
      }
    }

    void pollStatus()
    pollTimerRef.current = setInterval(() => {
      void pollStatus()
    }, 500)

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current)
        pollTimerRef.current = null
      }
    }
  }, [jobId, isExporting, projectId])

  const handleExport = async () => {
    setError(null)
    setOutputPath(null)
    setDurationMs(null)
    setProgress(0)
    setStatus('bundling')

    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/export`,
        { method: 'POST' },
      )
      const payload = (await res.json().catch(() => ({}))) as {
        jobId?: string
        error?: string
      }
      if (!res.ok || !payload.jobId) {
        throw new Error(payload.error || 'Failed to start export')
      }
      setJobId(payload.jobId)
    } catch (err) {
      setStatus('error')
      setError(err instanceof Error ? err.message : 'Failed to start export')
    }
  }

  const percent = Math.round(Math.max(0, Math.min(1, progress)) * 100)

  const statusLabel = (() => {
    switch (status) {
      case 'bundling':
        return 'Bundling Remotion composition...'
      case 'rendering':
        return `Rendering MP4... ${percent}%`
      case 'done':
        return durationMs
          ? `Export complete in ${(durationMs / 1000).toFixed(1)}s`
          : 'Export complete'
      case 'error':
        return error || 'Export failed'
      default:
        return ''
    }
  })()

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleExport}
          disabled={isExporting || editedDurationSec <= 0}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isExporting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          {isExporting ? 'Exporting...' : 'Export MP4'}
        </button>

        {status !== 'idle' && (
          <div className="flex items-center gap-1.5 text-xs">
            {status === 'done' && (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            )}
            {status === 'error' && (
              <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
            )}
            <span
              className={
                status === 'error'
                  ? 'text-rose-300'
                  : status === 'done'
                    ? 'text-emerald-300'
                    : 'text-zinc-300'
              }
            >
              {statusLabel}
            </span>
          </div>
        )}
      </div>

      {isExporting && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-200"
            style={{ width: `${status === 'bundling' ? 8 : Math.max(8, percent)}%` }}
          />
        </div>
      )}

      {status === 'done' && outputPath && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-1.5 font-mono text-[11px] text-emerald-200 break-all">
          {outputPath}
        </div>
      )}
    </div>
  )
}
