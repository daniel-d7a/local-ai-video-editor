import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { deriveSilenceCuts, mergeSilenceCutsForSource } from './cuts'
import { logError, logInfo } from './logger'
import {
  getGlossaryPath,
  getProject,
  getRawAnalysisPathForSource,
  readAllRawAnalyses,
  readRawAnalysisForSource,
  updateProject,
} from './project-store'
import type {
  AnalyzeRequest,
  MediaSource,
  Project,
  RawAnalysis,
  WhisperConfig,
} from './schema'

export type AnalyzeJobStatus = 'running' | 'done' | 'error'

export interface AnalyzeJob {
  jobId: string
  projectId: string
  status: AnalyzeJobStatus
  message: string
  project?: Project
  rawAnalyses?: Record<string, RawAnalysis>
  rawAnalysis?: RawAnalysis | null
  error?: string
  details?: string
}

const analyzeJobs = new Map<string, AnalyzeJob>()

export function getAnalyzeJob(jobId: string): AnalyzeJob | null {
  return analyzeJobs.get(jobId) ?? null
}

function updateAnalyzeJob(jobId: string, patch: Partial<AnalyzeJob>): void {
  const existing = analyzeJobs.get(jobId)
  if (!existing) return
  analyzeJobs.set(jobId, { ...existing, ...patch })
}

function runUvAnalyze(
  args: string[],
  onProgressLine: (line: string) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('uv', args, {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    let stderrTail = ''
    let stdoutTail = ''

    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error('Speech analysis timed out after 15 minutes'))
    }, 900_000)

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutTail = (stdoutTail + chunk.toString('utf8')).slice(-2500)
    })

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8')
      stderrTail = (stderrTail + text).slice(-4000)
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      const last = lines[lines.length - 1]
      if (last) {
        onProgressLine(last)
      }
    })

    child.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })

    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) {
        resolve()
      } else {
        const details = stderrTail.trim() || stdoutTail.trim()
        reject(
          new Error(details || `uv exited with code ${code ?? 'unknown'}`),
        )
      }
    })
  })
}

export async function startAnalyzeJob(
  projectId: string,
  parsedBody: AnalyzeRequest,
): Promise<{ jobId: string }> {
  const project = await getProject(projectId)
  if (!project) {
    throw new Error('Project not found')
  }

  const model: WhisperConfig['model'] =
    parsedBody.model ?? project.whisper.model
  const computeType: WhisperConfig['computeType'] =
    parsedBody.computeType ?? project.whisper.computeType

  let targetSources: MediaSource[] = []

  if (parsedBody.sourceId) {
    const found = project.sources.find((s) => s.id === parsedBody.sourceId)
    if (!found) {
      throw new Error(`Media source "${parsedBody.sourceId}" not found`)
    }
    if (found.kind !== 'video') {
      throw new Error(`Media source "${found.label}" is not a video`)
    }
    targetSources = [found]
  } else {
    const video1SourceIds = Array.from(
      new Set(
        project.videoClips
          .filter((c) => c.track === 'video1')
          .map((c) => c.sourceId),
      ),
    )
    const candidateIds =
      video1SourceIds.length > 0 ? video1SourceIds : ['src-1']

    const video1Sources = candidateIds
      .map((sid) => project.sources.find((s) => s.id === sid))
      .filter((s): s is MediaSource => s !== undefined && s.kind === 'video')

    if (video1Sources.length === 0) {
      throw new Error('No video sources found on Video 1 to analyze')
    }

    if (parsedBody.analyzeAll) {
      targetSources = video1Sources
    } else {
      const existing = await readAllRawAnalyses(
        project.id,
        video1Sources.map((s) => s.id),
      )
      const uncached = video1Sources.filter((s) => !existing[s.id])
      targetSources = uncached.length > 0 ? uncached : video1Sources
    }
  }

  const jobId = randomUUID()
  logInfo('analyze', 'Queued speech analysis job', {
    jobId,
    projectId: project.id,
    model,
    computeType,
    sources: targetSources.map((s) => s.id),
  })
  analyzeJobs.set(jobId, {
    jobId,
    projectId: project.id,
    status: 'running',
    message: `Starting speech analysis (${targetSources.length} clip${targetSources.length === 1 ? '' : 's'})...`,
  })

  void executeAnalyzeJob({
    jobId,
    projectId: project.id,
    targetSources,
    model,
    computeType,
  })

  return { jobId }
}

async function executeAnalyzeJob({
  jobId,
  projectId,
  targetSources,
  model,
  computeType,
}: {
  jobId: string
  projectId: string
  targetSources: MediaSource[]
  model: WhisperConfig['model']
  computeType: WhisperConfig['computeType']
}): Promise<void> {
  try {
    const project = await getProject(projectId)
    if (!project) {
      throw new Error('Project not found')
    }

    const glossaryPath = getGlossaryPath()
    const workerScript = path.resolve(process.cwd(), 'worker', 'analyze.py')
    let hasGlossary = false
    try {
      await fs.access(glossaryPath)
      hasGlossary = true
    } catch {
      // Glossary file is optional
    }

    let nextWords = [...project.words]
    let nextCuts = [...project.cuts]
    let nextSources = [...project.sources]
    let nextVideoClips = [...project.videoClips]
    let nextSourceVideoDuration = project.sourceVideo.durationSec

    for (let i = 0; i < targetSources.length; i++) {
      const targetSource = targetSources[i]
      updateAnalyzeJob(jobId, {
        message: `[${i + 1}/${targetSources.length}] Analyzing ${targetSource.label}...`,
      })

      const rawAnalysisPath = getRawAnalysisPathForSource(
        project.id,
        targetSource.id,
      )

      const args = [
        'run',
        '--project',
        'worker',
        'python',
        workerScript,
        targetSource.path,
        '--out',
        rawAnalysisPath,
        '--model',
        model,
        '--compute-type',
        computeType,
      ]
      if (hasGlossary) {
        args.push('--glossary', glossaryPath)
      }

      try {
        await runUvAnalyze(args, (line) => {
          logInfo('analyze', line, { jobId, sourceId: targetSource.id })
          updateAnalyzeJob(jobId, {
            message: `[${i + 1}/${targetSources.length}] ${line}`,
          })
        })
      } catch (err) {
        const details = err instanceof Error ? err.message : 'Unknown uv error'
        logError('analyze', `Speech analysis failed for ${targetSource.label}`, {
          jobId,
          projectId,
          sourceId: targetSource.id,
          details,
        })
        updateAnalyzeJob(jobId, {
          status: 'error',
          error: `Speech analysis worker failed for ${targetSource.label}`,
          details,
        })
        return
      }

      const rawAnalysis = await readRawAnalysisForSource(
        project.id,
        targetSource.id,
      )
      if (!rawAnalysis) {
        updateAnalyzeJob(jobId, {
          status: 'error',
          error: `Speech analysis completed but raw-analysis-${targetSource.id}.json was not found`,
        })
        return
      }

      const taggedWords = rawAnalysis.words.map((w) => ({
        id: `${targetSource.id}-${w.id}`,
        sourceId: targetSource.id,
        rawText: w.rawText,
        displayText: w.rawText,
        startSec: w.startSec,
        endSec: w.endSec,
        probability: w.probability,
        deleted: false,
      }))

      nextWords = [
        ...nextWords.filter((w) => (w.sourceId ?? 'src-1') !== targetSource.id),
        ...taggedWords,
      ]

      const effectiveDuration =
        targetSource.durationSec > 0
          ? targetSource.durationSec
          : rawAnalysis.durationSec

      const silenceCuts = deriveSilenceCuts(
        rawAnalysis.speechIntervals,
        effectiveDuration,
        project.silenceSettings,
        targetSource.id,
      )
      nextCuts = mergeSilenceCutsForSource(
        nextCuts,
        silenceCuts,
        targetSource.id,
      )

      if (targetSource.durationSec <= 0 && rawAnalysis.durationSec > 0) {
        nextSources = nextSources.map((s) =>
          s.id === targetSource.id
            ? { ...s, durationSec: rawAnalysis.durationSec }
            : s,
        )
        nextVideoClips = nextVideoClips.map((c) =>
          c.sourceId === targetSource.id && c.sourceEndSec <= 0
            ? { ...c, sourceEndSec: rawAnalysis.durationSec }
            : c,
        )
        if (targetSource.id === 'src-1' && nextSourceVideoDuration <= 0) {
          nextSourceVideoDuration = rawAnalysis.durationSec
        }
      }
    }

    const updatedProject = await updateProject(project.id, {
      whisper: {
        model,
        computeType,
      },
      words: nextWords,
      cuts: nextCuts,
      sources: nextSources,
      videoClips: nextVideoClips,
      ...(nextSourceVideoDuration !== project.sourceVideo.durationSec
        ? {
            sourceVideo: {
              durationSec: nextSourceVideoDuration,
            },
          }
        : {}),
    })

    if (!updatedProject) {
      throw new Error('Project not found during update')
    }

    const allVideoSourceIds = updatedProject.sources
      .filter((s) => s.kind === 'video')
      .map((s) => s.id)
    const rawAnalyses = await readAllRawAnalyses(
      updatedProject.id,
      allVideoSourceIds,
    )

    logInfo('analyze', 'Speech analysis completed', {
      jobId,
      projectId,
      wordCount: updatedProject.words.length,
      cutCount: updatedProject.cuts.length,
    })
    updateAnalyzeJob(jobId, {
      status: 'done',
      message: 'Speech analysis complete',
      project: updatedProject,
      rawAnalyses,
      rawAnalysis:
        rawAnalyses['src-1'] ?? Object.values(rawAnalyses)[0] ?? null,
    })
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to run speech analysis'
    logError('analyze', message, { jobId, projectId })
    updateAnalyzeJob(jobId, {
      status: 'error',
      error: message,
    })
  }
}
