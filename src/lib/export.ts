import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { bundle } from '@remotion/bundler'
import { renderMedia, selectComposition } from '@remotion/renderer'
import { resolveAnchoredTime } from './anchoring'
import { buildAssSubtitles } from './ass-captions'
import {
  buildUnifiedTimeline,
  sourceToTimelineSec,
  type TimelineSegment,
} from './cuts'
import { logError, logInfo, logWarn } from './logger'
import {
  getGlobalSfxFilePath,
  getProject,
} from './project-store'
import {
  ASPECT_RATIO_DIMENSIONS,
  type AudioTrackItem,
  type MediaSource,
  type Project,
  type VideoClip,
} from './schema'
import type { ExportCompositionProps } from '~/remotion/Root'

const execFileAsync = promisify(execFile)

export type ExportJobStatus = 'bundling' | 'rendering' | 'done' | 'error'

export interface ExportJob {
  jobId: string
  projectId: string
  status: ExportJobStatus
  progress: number
  outputPath?: string
  durationMs?: number
  error?: string
}

const exportJobs = new Map<string, ExportJob>()

let cachedBundlePath: string | null = null
let bundlePromise: Promise<string> | null = null
let cachedFfmpegPath: string | null | undefined

/**
 * Resolve an ffmpeg executable from env, PATH, or worker/.venv imageio_ffmpeg.
 * Returns undefined to let Remotion fall back to its own bundled binary.
 */
export async function resolveFfmpegExecutable(): Promise<string | undefined> {
  if (cachedFfmpegPath !== undefined) {
    return cachedFfmpegPath ?? undefined
  }

  const envPath = process.env.FFMPEG_PATH?.trim()
  if (envPath) {
    try {
      await fs.access(envPath)
      cachedFfmpegPath = envPath
      return envPath
    } catch {
      // Ignore invalid env override
    }
  }

  try {
    const { stdout } = await execFileAsync('which', ['ffmpeg'], {
      timeout: 3000,
    })
    const pathBin = stdout.trim()
    if (pathBin) {
      cachedFfmpegPath = pathBin
      return pathBin
    }
  } catch {
    // Not on PATH
  }

  // Fallback to imageio_ffmpeg bundled inside worker/.venv
  try {
    const venvLibDir = path.resolve(process.cwd(), 'worker', '.venv', 'lib')
    const pyDirs = await fs.readdir(venvLibDir)
    for (const pyDir of pyDirs) {
      if (!pyDir.startsWith('python')) continue
      const binDir = path.join(
        venvLibDir,
        pyDir,
        'site-packages',
        'imageio_ffmpeg',
        'binaries',
      )
      try {
        const files = await fs.readdir(binDir)
        const ffmpegBin = files.find((f) => f.startsWith('ffmpeg'))
        if (ffmpegBin) {
          const fullPath = path.join(binDir, ffmpegBin)
          await fs.access(fullPath)
          cachedFfmpegPath = fullPath
          return fullPath
        }
      } catch {
        // Continue searching
      }
    }
  } catch {
    // No worker/.venv
  }

  cachedFfmpegPath = null
  return undefined
}

/**
 * Bundle the Remotion entry point once and cache the served bundle directory.
 */
export async function getRemotionBundle(): Promise<string> {
  if (cachedBundlePath) {
    try {
      await fs.access(cachedBundlePath)
      return cachedBundlePath
    } catch {
      cachedBundlePath = null
    }
  }

  if (!bundlePromise) {
    const entryPoint = path.resolve(process.cwd(), 'src', 'remotion', 'index.ts')
    bundlePromise = bundle({
      entryPoint,
      webpackOverride: (config) => ({
        ...config,
        resolve: {
          ...config.resolve,
          alias: {
            ...config.resolve?.alias,
            '~': path.resolve(process.cwd(), 'src'),
          },
        },
      }),
    })
      .then((serveUrl) => {
        cachedBundlePath = serveUrl
        return serveUrl
      })
      .finally(() => {
        bundlePromise = null
      })
  }

  return bundlePromise
}

export function getExportJob(jobId: string): ExportJob | null {
  return exportJobs.get(jobId) ?? null
}

function updateExportJob(jobId: string, patch: Partial<ExportJob>): void {
  const existing = exportJobs.get(jobId)
  if (!existing) return
  exportJobs.set(jobId, { ...existing, ...patch })
}

export interface StartExportOptions {
  projectId: string
  videoOrigin: string
}

/**
 * Start an asynchronous MP4 export job for a project in 'edited' mode.
 */
export async function startProjectExport({
  projectId,
  videoOrigin,
}: StartExportOptions): Promise<{ jobId: string }> {
  const project = await getProject(projectId)
  if (!project) {
    throw new Error('Project not found')
  }

  const timeline = buildUnifiedTimeline(project, 'edited')
  if (timeline.segments.length === 0 || timeline.totalDurationSec <= 0) {
    throw new Error('Cannot export: edited timeline has no remaining segments')
  }

  const jobId = randomUUID()
  logInfo('export', 'Queued MP4 export job', {
    jobId,
    projectId: project.id,
    segments: timeline.segments.length,
    durationSec: Number(timeline.totalDurationSec.toFixed(2)),
  })
  exportJobs.set(jobId, {
    jobId,
    projectId: project.id,
    status: 'bundling',
    progress: 0,
  })

  // Run export in background without blocking the HTTP response
  void runProjectExportJob({
    jobId,
    projectId: project.id,
    videoOrigin,
  })

  return { jobId }
}

async function detectAudioStream(videoPath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'a',
        '-show_entries',
        'stream=index',
        '-of',
        'csv=p=0',
        videoPath,
      ],
      { timeout: 5000 },
    )
    return stdout.trim().length > 0
  } catch {
    return true
  }
}

interface FfmpegInputSpec {
  filePath: string
  isWebmOverlay?: boolean
  ssSec?: number
  toSec?: number
  cudaHwaccel?: boolean
}

interface ResolvedExportSegment {
  seg: TimelineSegment
  inputIndex: number
  hasAudio: boolean
  preTrimmed: boolean
  sourceWidth: number
  sourceHeight: number
}

interface ResolvedExportVideo2 {
  clip: VideoClip
  source: MediaSource
  inputIndex: number
  hasAudio: boolean
  timelineStartSec: number
  timelineEndSec: number
  durationSec: number
}

interface ResolvedExportAudioClip {
  clip: AudioTrackItem
  inputIndex: number
  timelineStartSec: number
  durationSec: number
}

interface ResolvedCutSfx {
  inputIndex: number
  timelineStartSec: number
  durationSec: number
}

async function resolveAudioAssetPath(
  assetPath: string,
  project: Project,
): Promise<string | null> {
  if (assetPath.startsWith('/api/sfx/')) {
    const rawName = assetPath.slice('/api/sfx/'.length).split('?')[0] ?? ''
    const decoded = decodeURIComponent(rawName)
    return getGlobalSfxFilePath(decoded)
  }

  if (assetPath.startsWith('/api/projects/')) {
    const match = assetPath.match(/\/media\/([^/?#]+)/)
    if (match?.[1]) {
      const sourceId = decodeURIComponent(match[1])
      const source = project.sources.find((s) => s.id === sourceId)
      return source?.path ?? null
    }
  }

  if (path.isAbsolute(assetPath)) {
    return assetPath
  }

  return getGlobalSfxFilePath(assetPath)
}

function buildSpeechIntervalsForDucking(
  project: Project,
  segments: TimelineSegment[],
): Array<{ start: number; end: number }> {
  const rawIntervals: Array<{ start: number; end: number }> = []

  for (const word of project.words) {
    if (word.deleted) continue
    const wordSourceId = word.sourceId ?? 'src-1'
    const wordMid = (word.startSec + word.endSec) / 2
    const seg = segments.find(
      (s) =>
        (!s.sourceId || s.sourceId === wordSourceId) &&
        wordMid >= s.sourceStartSec - 0.001 &&
        wordMid <= s.sourceEndSec + 0.001,
    )
    if (!seg) continue

    const start = Math.max(
      0,
      sourceToTimelineSec(word.startSec, segments, word.sourceId) - 0.04,
    )
    const end = Math.max(
      start,
      sourceToTimelineSec(word.endSec, segments, word.sourceId) + 0.04,
    )
    if (end > start) {
      rawIntervals.push({ start, end })
    }
  }

  if (rawIntervals.length === 0) return []
  rawIntervals.sort((a, b) => a.start - b.start || a.end - b.end)

  const merged: Array<{ start: number; end: number }> = [rawIntervals[0]]
  for (let i = 1; i < rawIntervals.length; i++) {
    const prev = merged[merged.length - 1]
    const curr = rawIntervals[i]
    if (curr.start <= prev.end + 0.15) {
      prev.end = Math.max(prev.end, curr.end)
    } else {
      merged.push({ ...curr })
    }
  }
  return merged
}

function buildVideo2OverlayFilter({
  item,
  index,
  width,
  height,
  fps,
  baseLabel,
  nextLabel,
}: {
  item: ResolvedExportVideo2
  index: number
  width: number
  height: number
  fps: number
  baseLabel: string
  nextLabel: string
}): string[] {
  const srcStart = Math.max(0, item.clip.sourceStartSec).toFixed(4)
  const srcEnd = Math.max(
    item.clip.sourceStartSec + 0.02,
    item.clip.sourceStartSec + item.durationSec,
  ).toFixed(4)
  const tStart = item.timelineStartSec.toFixed(4)
  const tEnd = item.timelineEndSec.toFixed(4)

  let boxW = width
  let boxH = height
  let posX = 0
  let posY = 0

  switch (item.clip.layout) {
    case 'pip': {
      const isLandscape =
        item.source.width > 0 &&
        item.source.height > 0 &&
        item.source.width > item.source.height
      boxW = Math.max(64, Math.round(width * 0.34))
      boxH = Math.max(64, Math.round(boxW / (isLandscape ? 16 / 9 : 9 / 16)))
      posX = Math.max(0, width - boxW - 32)
      posY = 32
      break
    }
    case 'top-half-split': {
      boxW = width
      boxH = Math.max(64, Math.round(height / 2))
      posX = 0
      posY = 0
      break
    }
    case 'floating-card': {
      boxW = Math.max(64, Math.round(width * 0.8))
      boxH = Math.max(64, Math.round(height * 0.42))
      posX = Math.round(width * 0.1)
      posY = 48
      break
    }
    case 'full-screen':
    default:
      break
  }

  const v2Label = `v2_${index}`
  return [
    `[${item.inputIndex}:v]trim=start=${srcStart}:end=${srcEnd},setpts=PTS-STARTPTS+${tStart}/TB,fps=${fps},scale=w=${boxW}:h=${boxH}:force_original_aspect_ratio=increase,setsar=1,crop=${boxW}:${boxH}:(iw-${boxW})/2:(ih-${boxH})/2,format=yuva420p[${v2Label}]`,
    `[${baseLabel}][${v2Label}]overlay=x=${posX}:y=${posY}:enable='between(t,${tStart},${tEnd})':eof_action=pass[${nextLabel}]`,
  ]
}

function buildFilterComplexScript({
  segments,
  video2Items,
  audioClipItems,
  cutSfxItems,
  speechIntervals,
  overlayInputIndex,
  assSubtitlesPath,
  width,
  height,
  fps,
  defaultCropOffsetX,
}: {
  segments: ResolvedExportSegment[]
  video2Items: ResolvedExportVideo2[]
  audioClipItems: ResolvedExportAudioClip[]
  cutSfxItems: ResolvedCutSfx[]
  speechIntervals: Array<{ start: number; end: number }>
  overlayInputIndex: number | null
  assSubtitlesPath?: string | null
  width: number
  height: number
  fps: number
  defaultCropOffsetX: number
}): { script: string; hasOutputAudio: boolean } {
  const lines: string[] = []
  const concatInputs: string[] = []
  const anyVideo1Audio = segments.some((s) => s.hasAudio)

  segments.forEach(
    (
      { seg, inputIndex, hasAudio, preTrimmed, sourceWidth, sourceHeight },
      idx,
    ) => {
      const start = seg.sourceStartSec.toFixed(4)
      const end = seg.sourceEndSec.toFixed(4)
      const segDur = Math.max(0.01, seg.sourceEndSec - seg.sourceStartSec)

      const cropOffset =
        seg.cropOffsetX !== undefined ? seg.cropOffsetX : defaultCropOffsetX
      const clampedOffset = Math.max(-1, Math.min(1, cropOffset))
      const posXFactor = (0.5 + clampedOffset * 0.5).toFixed(4)

      const needsScaleCrop =
        sourceWidth !== width ||
        sourceHeight !== height ||
        Math.abs(clampedOffset) > 0.001

      let videoFilter = preTrimmed
        ? `[${inputIndex}:v]setpts=PTS-STARTPTS`
        : `[${inputIndex}:v]trim=start=${start}:end=${end},setpts=PTS-STARTPTS`

      if (needsScaleCrop) {
        videoFilter += `,scale=w=${width}:h=${height}:force_original_aspect_ratio=increase,setsar=1,crop=${width}:${height}:(iw-${width})*${posXFactor}:(ih-${height})/2`
      } else {
        videoFilter += `,setsar=1`
      }

      videoFilter += `,fps=${fps}`

      if (seg.zoomPreset === '1.1x' || seg.zoomPreset === '1.15x') {
        const z = seg.zoomPreset === '1.1x' ? 1.1 : 1.15
        videoFilter += `,scale=round(iw*${z}):round(ih*${z}),crop=${width}:${height}:(iw-${width})/2:(ih-${height})/2`
      }

      lines.push(`${videoFilter},format=yuv420p[v${idx}]`)

      if (anyVideo1Audio) {
        if (hasAudio) {
          let audioFilter = preTrimmed
            ? `[${inputIndex}:a]asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo`
            : `[${inputIndex}:a]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo`
          if (segDur > 0.05) {
            const fadeOutStart = Math.max(0.02, segDur - 0.02).toFixed(4)
            audioFilter += `,afade=t=in:st=0:d=0.02,afade=t=out:st=${fadeOutStart}:d=0.02`
          }
          lines.push(`${audioFilter}[a${idx}]`)
        } else {
          lines.push(
            `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${segDur.toFixed(4)}[a${idx}]`,
          )
        }
        concatInputs.push(`[v${idx}][a${idx}]`)
      } else {
        concatInputs.push(`[v${idx}]`)
      }
    },
  )

  if (anyVideo1Audio) {
    lines.push(
      `${concatInputs.join('')}concat=n=${segments.length}:v=1:a=1[vbase][av1]`,
    )
  } else {
    lines.push(`${concatInputs.join('')}concat=n=${segments.length}:v=1:a=0[vbase]`)
  }

  // Composite Video 2 overlays onto [vbase]
  let currentVideoLabel = 'vbase'
  video2Items.forEach((item, idx) => {
    const nextLabel = `vcomp_${idx}`
    lines.push(
      ...buildVideo2OverlayFilter({
        item,
        index: idx,
        width,
        height,
        fps,
        baseLabel: currentVideoLabel,
        nextLabel,
      }),
    )
    currentVideoLabel = nextLabel
  })

  // Composite Remotion OverlayComposition OR fast libass subtitles
  if (overlayInputIndex !== null) {
    lines.push(
      `[${currentVideoLabel}][${overlayInputIndex}:v]overlay=0:0:shortest=1:format=auto,format=yuv420p[vout]`,
    )
  } else if (assSubtitlesPath) {
    const escapeFilterPath = (p: string) =>
      p.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'")
    const escapedAss = escapeFilterPath(assSubtitlesPath)
    const fontsDir = path.resolve(process.cwd(), 'assets', 'fonts')
    const escapedFontsDir = escapeFilterPath(fontsDir)
    lines.push(
      `[${currentVideoLabel}]ass=filename='${escapedAss}':fontsdir='${escapedFontsDir}',format=yuv420p[vout]`,
    )
  } else {
    lines.push(`[${currentVideoLabel}]format=yuv420p[vout]`)
  }

  // Audio mixing: Video 1 + unmuted Video 2 + cut SFX + Audio/SFX track clips
  const audioMixInputs: string[] = []
  if (anyVideo1Audio) {
    audioMixInputs.push('[av1]')
  }

  video2Items.forEach((item, idx) => {
    if (item.clip.muteAudio || !item.hasAudio) return
    const srcStart = Math.max(0, item.clip.sourceStartSec).toFixed(4)
    const srcEnd = Math.max(
      item.clip.sourceStartSec + 0.02,
      item.clip.sourceStartSec + item.durationSec,
    ).toFixed(4)
    const delayMs = Math.max(0, Math.round(item.timelineStartSec * 1000))
    lines.push(
      `[${item.inputIndex}:a]atrim=start=${srcStart}:end=${srcEnd},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${delayMs}|${delayMs}[av2_${idx}]`,
    )
    audioMixInputs.push(`[av2_${idx}]`)
  })

  cutSfxItems.forEach((item, idx) => {
    const dur = Math.max(0.05, item.durationSec).toFixed(4)
    const delayMs = Math.max(0, Math.round(item.timelineStartSec * 1000))
    lines.push(
      `[${item.inputIndex}:a]atrim=start=0:end=${dur},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${delayMs}|${delayMs}[acutsfx_${idx}]`,
    )
    audioMixInputs.push(`[acutsfx_${idx}]`)
  })

  const duckExpr =
    speechIntervals.length > 0
      ? speechIntervals
          .map(
            (iv) => `between(t,${iv.start.toFixed(3)},${iv.end.toFixed(3)})`,
          )
          .join('+')
      : ''

  audioClipItems.forEach((item, idx) => {
    const dur = Math.max(0.02, item.durationSec)
    const delayMs = Math.max(0, Math.round(item.timelineStartSec * 1000))
    const baseVol = Math.max(0, Math.min(2, item.clip.volume ?? 0.8))

    const filters: string[] = [
      `atrim=start=0:end=${dur.toFixed(4)}`,
      'asetpts=PTS-STARTPTS',
      'aresample=48000',
      'aformat=sample_fmts=fltp:channel_layouts=stereo',
      `volume=${baseVol.toFixed(4)}`,
    ]

    if (item.clip.fadeInSec > 0) {
      const fadeIn = Math.min(dur, item.clip.fadeInSec).toFixed(4)
      filters.push(`afade=t=in:st=0:d=${fadeIn}`)
    }

    if (item.clip.fadeOutSec > 0 && dur > 0.02) {
      const fadeOut = Math.min(dur, item.clip.fadeOutSec)
      const fadeOutStart = Math.max(0, dur - fadeOut).toFixed(4)
      filters.push(`afade=t=out:st=${fadeOutStart}:d=${fadeOut.toFixed(4)}`)
    }

    filters.push(`adelay=${delayMs}|${delayMs}`)

    if (item.clip.autoDuck && duckExpr) {
      filters.push(`volume='if(${duckExpr},0.3,1)':eval=frame`)
    }

    lines.push(`[${item.inputIndex}:a]${filters.join(',')}[aext_${idx}]`)
    audioMixInputs.push(`[aext_${idx}]`)
  })

  const hasOutputAudio = audioMixInputs.length > 0
  if (audioMixInputs.length === 1) {
    lines.push(`${audioMixInputs[0]}anull[aout]`)
  } else if (audioMixInputs.length > 1) {
    lines.push(
      `${audioMixInputs.join('')}amix=inputs=${audioMixInputs.length}:duration=first:dropout_transition=0:normalize=0[aout]`,
    )
  }

  return { script: lines.join(';\n'), hasOutputAudio }
}

function runFfmpegEncode({
  ffmpegBin,
  inputs,
  filterScriptPath,
  outputPath,
  hasAudio,
  useNvenc,
  totalDurationSec,
  onProgress,
}: {
  ffmpegBin: string
  inputs: FfmpegInputSpec[]
  filterScriptPath: string
  outputPath: string
  hasAudio: boolean
  useNvenc: boolean
  totalDurationSec: number
  onProgress: (ratio: number) => void
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const args: string[] = ['-y']
    for (const input of inputs) {
      if (input.isWebmOverlay) {
        args.push('-c:v', 'libvpx')
      }
      if (useNvenc && input.cudaHwaccel) {
        args.push('-hwaccel', 'cuda')
      }
      if (input.ssSec !== undefined && input.toSec !== undefined) {
        args.push(
          '-ss',
          input.ssSec.toFixed(4),
          '-to',
          input.toSec.toFixed(4),
        )
      }
      args.push('-i', input.filePath)
    }

    args.push('-filter_complex_script', filterScriptPath, '-map', '[vout]')
    if (hasAudio) {
      args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '192k')
    }

    if (useNvenc) {
      args.push('-c:v', 'h264_nvenc', '-preset', 'p2', '-cq', '22')
    } else {
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-threads', '4')
    }

    args.push(
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-progress',
      'pipe:1',
      '-nostats',
      outputPath,
    )

    const child = spawn(ffmpegBin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stderrTail = ''
    const totalUs = Math.max(1, totalDurationSec * 1_000_000)

    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8')
      for (const line of text.split(/\r?\n/)) {
        if (line.startsWith('out_time_us=')) {
          const us = Number.parseInt(line.slice('out_time_us='.length), 10)
          if (Number.isFinite(us) && us >= 0) {
            onProgress(Math.max(0, Math.min(1, us / totalUs)))
          }
        }
      }
    })

    child.stderr.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2500)
    })

    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) {
        onProgress(1)
        resolve()
      } else {
        reject(
          new Error(
            `FFmpeg (${useNvenc ? 'h264_nvenc' : 'libx264'}) exited with code ${code}: ${stderrTail.trim()}`,
          ),
        )
      }
    })
  })
}

async function runProjectExportJob({
  jobId,
  projectId,
  videoOrigin,
}: {
  jobId: string
  projectId: string
  videoOrigin: string
}): Promise<void> {
  const startedAt = Date.now()
  const tempFiles: string[] = []

  try {
    const project = await getProject(projectId)
    if (!project) {
      throw new Error('Project not found')
    }

    const timeline = buildUnifiedTimeline(project, 'edited')
    if (timeline.segments.length === 0 || timeline.totalDurationSec <= 0) {
      throw new Error('Cannot export: edited timeline has no remaining segments')
    }

    const fps = Math.min(project.fps || 30, 30)
    const dims =
      ASPECT_RATIO_DIMENSIONS[project.aspectRatio] ??
      ASPECT_RATIO_DIMENSIONS['9:16']

    const ffmpegBin = (await resolveFfmpegExecutable()) ?? 'ffmpeg'
    const hasCaptions = project.captions.enabled && project.words.length > 0
    const hasExportableOverlays = project.visualOverlays.some(
      (item) =>
        item.kind === 'diagram' ||
        (item.kind === 'image' &&
          Boolean(item.mediaSourceId) &&
          (project.sources.length === 0 ||
            project.sources.some((s) => s.id === item.mediaSourceId))),
    )
    const needsRemotionOverlay = hasExportableOverlays

    let overlayMovPath: string | null = null
    let assSubtitlesPath: string | null = null

    if (needsRemotionOverlay) {
      const overlayFps = Math.min(fps, 30)
      const overlayFrames = Math.max(
        1,
        Math.round(timeline.totalDurationSec * overlayFps),
      )

      updateExportJob(jobId, { status: 'bundling', progress: 0 })
      const bundleLocation = await getRemotionBundle()
      updateExportJob(jobId, { status: 'rendering', progress: 0.05 })

      const inputProps: ExportCompositionProps = {
        videoSrc: '',
        cropOffsetX: project.sourceVideo.cropOffsetX,
        previewMode: 'edited',
        segments: timeline.segments,
        activeCuts: timeline.activeCuts,
        words: project.words,
        cuts: project.cuts,
        captions: project.captions,
        visualOverlays: project.visualOverlays,
        sources: project.sources,
        projectId: project.id,
        mediaBaseUrl: videoOrigin,
        isExport: true,
        aspectRatio: project.aspectRatio,
        fps: overlayFps,
        durationInFrames: overlayFrames,
      }

      const composition = await selectComposition({
        serveUrl: bundleLocation,
        id: 'OverlayComposition',
        inputProps: inputProps as unknown as Record<string, unknown>,
        ...(ffmpegBin !== 'ffmpeg' ? { ffmpegExecutable: ffmpegBin } : {}),
      })

      overlayMovPath = path.join(os.tmpdir(), `overlays-${jobId}.mov`)
      tempFiles.push(overlayMovPath)

      await renderMedia({
        composition,
        serveUrl: bundleLocation,
        codec: 'prores',
        proResProfile: '4444',
        pixelFormat: 'yuva444p10le',
        imageFormat: 'png',
        concurrency: 2,
        outputLocation: overlayMovPath,
        inputProps: inputProps as unknown as Record<string, unknown>,
        ...(ffmpegBin !== 'ffmpeg' ? { ffmpegExecutable: ffmpegBin } : {}),
        onProgress: ({ progress }) => {
          const scaled = 0.05 + Math.max(0, Math.min(1, progress)) * 0.5
          updateExportJob(jobId, {
            status: 'rendering',
            progress: scaled,
          })
        },
      })
    } else {
      updateExportJob(jobId, { status: 'rendering', progress: 0.05 })
      if (hasCaptions) {
        assSubtitlesPath = path.join(os.tmpdir(), `captions-${jobId}.ass`)
        tempFiles.push(assSubtitlesPath)
        const assContent = buildAssSubtitles({
          words: project.words,
          cuts: project.cuts,
          captions: project.captions,
          segments: timeline.segments,
          width: dims.width,
          height: dims.height,
        })
        await fs.writeFile(assSubtitlesPath, assContent, 'utf8')
      }
    }

    // Collect unique media inputs
    const inputs: FfmpegInputSpec[] = []
    const pathToIndex = new Map<string, number>()
    const audioStreamCache = new Map<string, boolean>()

    async function registerFile(
      filePath: string,
    ): Promise<{ index: number; hasAudio: boolean } | null> {
      const resolved = path.resolve(filePath)
      const existingIdx = pathToIndex.get(resolved)
      if (existingIdx !== undefined) {
        return {
          index: existingIdx,
          hasAudio: audioStreamCache.get(resolved) ?? false,
        }
      }
      try {
        await fs.access(resolved)
      } catch {
        return null
      }
      const hasAudio = await detectAudioStream(resolved)
      const index = inputs.length
      inputs.push({ filePath: resolved })
      pathToIndex.set(resolved, index)
      audioStreamCache.set(resolved, hasAudio)
      return { index, hasAudio }
    }

    async function registerSeekedSegment(
      filePath: string,
      ssSec: number,
      toSec: number,
    ): Promise<{ index: number; hasAudio: boolean } | null> {
      const resolved = path.resolve(filePath)
      let hasAudio = audioStreamCache.get(resolved)
      if (hasAudio === undefined) {
        try {
          await fs.access(resolved)
        } catch {
          return null
        }
        hasAudio = await detectAudioStream(resolved)
        audioStreamCache.set(resolved, hasAudio)
      }
      const index = inputs.length
      inputs.push({ filePath: resolved, ssSec, toSec, cudaHwaccel: true })
      return { index, hasAudio }
    }

    // 1. Video 1 segments + per-cut SFX
    const useFastSeek = timeline.segments.length <= 40
    const resolvedSegments: ResolvedExportSegment[] = []
    const cutSfxItems: ResolvedCutSfx[] = []

    for (const seg of timeline.segments) {
      const source = seg.sourceId
        ? project.sources.find((s) => s.id === seg.sourceId)
        : undefined
      const filePath = source?.path ?? project.sourceVideo.path
      const sourceWidth = source?.width ?? project.sourceVideo.width
      const sourceHeight = source?.height ?? project.sourceVideo.height

      const reg = useFastSeek
        ? await registerSeekedSegment(
            filePath,
            seg.sourceStartSec,
            seg.sourceEndSec,
          )
        : await registerFile(filePath)
      if (!reg) {
        throw new Error(`Source video file not found: ${filePath}`)
      }
      resolvedSegments.push({
        seg,
        inputIndex: reg.index,
        hasAudio: reg.hasAudio,
        preTrimmed: useFastSeek,
        sourceWidth,
        sourceHeight,
      })

      if (seg.cutSfxAssetId && seg.cutSfxAssetId !== 'none') {
        const sfxPath = await getGlobalSfxFilePath(seg.cutSfxAssetId)
        if (sfxPath) {
          const sfxReg = await registerFile(sfxPath)
          if (sfxReg && sfxReg.hasAudio) {
            cutSfxItems.push({
              inputIndex: sfxReg.index,
              timelineStartSec: seg.timelineStartSec,
              durationSec: Math.min(seg.durationSec, 2),
            })
          }
        }
      }
    }

    // 2. Video 2 clips
    const video2Items: ResolvedExportVideo2[] = []
    for (const clip of project.videoClips) {
      if (clip.track !== 'video2') continue
      const clipDur = Math.max(0.1, clip.sourceEndSec - clip.sourceStartSec)
      const resolved = resolveAnchoredTime(
        {
          anchorWordId: clip.anchorWordId,
          anchorOffsetSec: clip.anchorOffsetSec,
          timelineStartSec: clip.timelineStartSec ?? 0,
          durationSec: clipDur,
        },
        project.words,
        timeline.segments,
        timeline.totalDurationSec,
      )
      const resolvedDur = resolved.endSec - resolved.startSec
      if (resolvedDur <= 0.02) continue

      const source = project.sources.find((s) => s.id === clip.sourceId)
      if (!source) continue
      const reg = await registerFile(source.path)
      if (!reg) continue

      video2Items.push({
        clip,
        source,
        inputIndex: reg.index,
        hasAudio: reg.hasAudio,
        timelineStartSec: resolved.startSec,
        timelineEndSec: resolved.endSec,
        durationSec: resolvedDur,
      })
    }

    // 3. Audio / SFX track clips
    const audioClipItems: ResolvedExportAudioClip[] = []
    for (const clip of project.audioClips) {
      if (clip.muted) continue
      const clipDur = clip.durationSec > 0 ? clip.durationSec : 1.5
      const resolved = resolveAnchoredTime(
        {
          anchorWordId: clip.anchorWordId,
          anchorOffsetSec: clip.anchorOffsetSec,
          timelineStartSec: clip.timelineStartSec,
          durationSec: clipDur,
        },
        project.words,
        timeline.segments,
        timeline.totalDurationSec,
      )
      const resolvedDur = resolved.endSec - resolved.startSec
      if (resolvedDur <= 0.02) continue

      const assetFile = await resolveAudioAssetPath(clip.assetPath, project)
      if (!assetFile) continue
      const reg = await registerFile(assetFile)
      if (!reg || !reg.hasAudio) continue

      audioClipItems.push({
        clip,
        inputIndex: reg.index,
        timelineStartSec: resolved.startSec,
        durationSec: resolvedDur,
      })
    }

    // 4. OverlayComposition ProRes 4444 input (when diagrams/images exist)
    let overlayInputIndex: number | null = null
    if (overlayMovPath) {
      overlayInputIndex = inputs.length
      inputs.push({ filePath: overlayMovPath })
    }

    const speechIntervals = audioClipItems.some((item) => item.clip.autoDuck)
      ? buildSpeechIntervalsForDucking(project, timeline.segments)
      : []

    const { script: filterScript, hasOutputAudio } = buildFilterComplexScript({
      segments: resolvedSegments,
      video2Items,
      audioClipItems,
      cutSfxItems,
      speechIntervals,
      overlayInputIndex,
      assSubtitlesPath,
      width: dims.width,
      height: dims.height,
      fps,
      defaultCropOffsetX: project.sourceVideo.cropOffsetX,
    })

    const filterScriptPath = path.join(os.tmpdir(), `filter-${jobId}.txt`)
    tempFiles.push(filterScriptPath)
    await fs.writeFile(filterScriptPath, filterScript, 'utf8')

    const exportsDir = path.resolve(
      process.cwd(),
      'projects',
      project.id,
      'exports',
    )
    await fs.mkdir(exportsDir, { recursive: true })

    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, '-')
      .replace('T', '_')
      .slice(0, 19)
    const outputPath = path.join(exportsDir, `${project.id}-${timestamp}.mp4`)

    const ffmpegBaseProgress = needsRemotionOverlay ? 0.55 : 0.05
    const ffmpegSpan = 1 - ffmpegBaseProgress

    const encodeWith = (useNvenc: boolean) =>
      runFfmpegEncode({
        ffmpegBin,
        inputs,
        filterScriptPath,
        outputPath,
        hasAudio: hasOutputAudio,
        useNvenc,
        totalDurationSec: timeline.totalDurationSec,
        onProgress: (ratio) => {
          updateExportJob(jobId, {
            status: 'rendering',
            progress: ffmpegBaseProgress + ratio * ffmpegSpan,
          })
        },
      })

    try {
      logInfo('export', 'Starting FFmpeg encode with h264_nvenc', {
        jobId,
        projectId,
      })
      await encodeWith(true)
    } catch (nvencErr) {
      logWarn('export', 'h264_nvenc failed, falling back to libx264', {
        jobId,
        projectId,
        reason:
          nvencErr instanceof Error ? nvencErr.message : String(nvencErr),
      })
      await encodeWith(false)
    }

    const durationMs = Date.now() - startedAt
    logInfo('export', 'MP4 export completed', {
      jobId,
      projectId,
      outputPath,
      durationMs,
    })
    updateExportJob(jobId, {
      status: 'done',
      progress: 1,
      outputPath,
      durationMs,
    })
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to export MP4'
    const durationMs = Date.now() - startedAt
    logError('export', message, { jobId, projectId, durationMs })
    updateExportJob(jobId, {
      status: 'error',
      error: message,
      durationMs,
    })
  } finally {
    await Promise.all(
      tempFiles.map((f) => fs.rm(f, { force: true }).catch(() => {})),
    )
  }
}
