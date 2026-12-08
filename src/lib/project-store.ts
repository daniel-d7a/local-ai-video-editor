import { execFile } from 'node:child_process'
import { createWriteStream, promises as fs } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import { promisify } from 'node:util'
import {
  CreateProjectInputSchema,
  MediaSourceSchema,
  ProjectSchema,
  RawAnalysisSchema,
  UpdateProjectInputSchema,
  type CreateProjectInput,
  type MediaSource,
  type MediaSourceKind,
  type Project,
  type RawAnalysis,
  type UpdateProjectInput,
} from './schema'
import { slugify } from './utils'

const execFileAsync = promisify(execFile)

const PROJECTS_DIR = path.resolve(process.cwd(), 'projects')
const GLOSSARY_PATH = path.resolve(process.cwd(), 'config', 'glossary.txt')
const GLOBAL_SFX_DIR = path.resolve(process.cwd(), 'assets', 'sfx')

const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.m4v',
  '.mov',
  '.webm',
  '.mkv',
  '.avi',
])
const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
])
const AUDIO_EXTENSIONS = new Set([
  '.wav',
  '.mp3',
  '.m4a',
  '.aac',
  '.ogg',
  '.flac',
])

function assertSafeId(id: string): string {
  if (!/^[a-z0-9][a-z0-9-_]*$/i.test(id)) {
    throw new Error('Invalid project id')
  }
  return id
}

function getProjectDir(id: string): string {
  return path.join(PROJECTS_DIR, assertSafeId(id))
}

function getProjectJsonPath(id: string): string {
  return path.join(getProjectDir(id), 'project.json')
}

export function getRawAnalysisPath(id: string): string {
  return path.join(getProjectDir(id), 'raw-analysis.json')
}

export function getRawAnalysisPathForSource(
  id: string,
  sourceId: string,
): string {
  return path.join(
    getProjectDir(id),
    `raw-analysis-${assertSafeId(sourceId)}.json`,
  )
}

export function getGlossaryPath(): string {
  return GLOSSARY_PATH
}

export function getProjectMediaDir(id: string): string {
  return path.join(getProjectDir(id), 'media')
}

export function getGlobalSfxDir(): string {
  return GLOBAL_SFX_DIR
}

export function migrateProjectToV2(project: Project): Project {
  if (project.sources.length === 0 && project.sourceVideo.path) {
    const primarySourceId = 'src-1'
    const primarySource: MediaSource = {
      id: primarySourceId,
      label: path.basename(project.sourceVideo.path),
      path: project.sourceVideo.path,
      kind: 'video',
      durationSec: project.sourceVideo.durationSec,
      width: project.sourceVideo.width,
      height: project.sourceVideo.height,
      cropOffsetX: project.sourceVideo.cropOffsetX,
    }

    const videoClips =
      project.videoClips.length === 0
        ? [
            {
              id: 'clip-1',
              sourceId: primarySourceId,
              track: 'video1' as const,
              sourceStartSec: 0,
              sourceEndSec: project.sourceVideo.durationSec,
              orderIndex: 0,
              muteAudio: false,
              zoomPreset: 'none' as const,
            },
          ]
        : project.videoClips

    const words = project.words.map((word) =>
      word.sourceId ? word : { ...word, sourceId: primarySourceId },
    )
    const cuts = project.cuts.map((cut) =>
      cut.sourceId ? cut : { ...cut, sourceId: primarySourceId },
    )

    return {
      ...project,
      sources: [primarySource],
      videoClips,
      words,
      cuts,
    }
  }

  return project
}

async function ensureProjectsDir(): Promise<void> {
  await fs.mkdir(PROJECTS_DIR, { recursive: true })
}

export async function probeVideoMetadata(videoPath: string): Promise<{
  durationSec: number
  width: number
  height: number
  fps: number
}> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        videoPath,
      ],
      { timeout: 10_000 },
    )
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string }
      streams?: Array<{
        codec_type?: string
        width?: number
        height?: number
        r_frame_rate?: string
        duration?: string
      }>
    }
    const videoStream = parsed.streams?.find((s) => s.codec_type === 'video')
    const durationRaw =
      parsed.format?.duration ?? videoStream?.duration ?? '0'
    const durationSec = Number.parseFloat(durationRaw)
    const width = videoStream?.width ?? 0
    const height = videoStream?.height ?? 0

    let fps = 30
    if (videoStream?.r_frame_rate) {
      const [numStr, denStr] = videoStream.r_frame_rate.split('/')
      const num = Number.parseFloat(numStr)
      const den = Number.parseFloat(denStr || '1')
      if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
        const computed = Math.round(num / den)
        if (computed > 0 && computed <= 120) {
          fps = computed
        }
      }
    }

    return {
      durationSec: Number.isFinite(durationSec) ? durationSec : 0,
      width,
      height,
      fps,
    }
  } catch {
    return { durationSec: 0, width: 0, height: 0, fps: 30 }
  }
}

async function resolveUniqueSlug(baseName: string): Promise<string> {
  await ensureProjectsDir()
  const baseSlug = slugify(baseName)
  let candidate = baseSlug
  let counter = 2

  while (true) {
    try {
      await fs.access(getProjectDir(candidate))
      candidate = `${baseSlug}-${counter}`
      counter += 1
    } catch {
      return candidate
    }
  }
}

export async function listProjects(): Promise<Project[]> {
  await ensureProjectsDir()
  const entries = await fs.readdir(PROJECTS_DIR, { withFileTypes: true })
  const projects: Project[] = []

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    try {
      const raw = await fs.readFile(getProjectJsonPath(entry.name), 'utf8')
      const parsed = migrateProjectToV2(ProjectSchema.parse(JSON.parse(raw)))
      projects.push(parsed)
    } catch {
      // Skip malformed or incomplete directories
    }
  }

  return projects.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  )
}

export async function getProject(id: string): Promise<Project | null> {
  try {
    const raw = await fs.readFile(getProjectJsonPath(id), 'utf8')
    return migrateProjectToV2(ProjectSchema.parse(JSON.parse(raw)))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null
    }
    throw err
  }
}

export async function createProject(input: CreateProjectInput): Promise<Project> {
  const data = CreateProjectInputSchema.parse(input)
  const resolvedVideoPath = path.resolve(data.videoPath)

  let stat
  try {
    stat = await fs.stat(resolvedVideoPath)
  } catch {
    throw new Error(`Video file not found at: ${resolvedVideoPath}`)
  }

  if (!stat.isFile()) {
    throw new Error(`Path is not a file: ${resolvedVideoPath}`)
  }

  const id = await resolveUniqueSlug(data.name)
  const metadata = await probeVideoMetadata(resolvedVideoPath)
  const now = new Date().toISOString()

  const project = migrateProjectToV2(
    ProjectSchema.parse({
      id,
      name: data.name,
      aspectRatio: data.aspectRatio,
      fps: metadata.fps || 30,
      sourceVideo: {
        path: resolvedVideoPath,
        durationSec: metadata.durationSec,
        width: metadata.width,
        height: metadata.height,
        cropOffsetX: 0,
      },
      createdAt: now,
      updatedAt: now,
    }),
  )

  await fs.mkdir(getProjectDir(id), { recursive: true })
  await fs.writeFile(
    getProjectJsonPath(id),
    JSON.stringify(project, null, 2),
    'utf8',
  )

  return project
}

export async function createProjectFromFile(input: {
  name: string
  aspectRatio: Project['aspectRatio']
  file: File
}): Promise<Project> {
  const trimmedName = input.name.trim()
  if (!trimmedName) {
    throw new Error('Project name is required')
  }
  if (!input.file || input.file.size === 0) {
    throw new Error('Please select a valid video file')
  }

  const id = await resolveUniqueSlug(trimmedName)
  const projectDir = getProjectDir(id)
  await fs.mkdir(projectDir, { recursive: true })

  const ext = path.extname(input.file.name || '').toLowerCase() || '.mp4'
  const destPath = path.resolve(path.join(projectDir, `source${ext}`))

  try {
    const webStream = input.file.stream() as unknown as NodeReadableStream
    await pipeline(Readable.fromWeb(webStream), createWriteStream(destPath))

    const metadata = await probeVideoMetadata(destPath)
    const now = new Date().toISOString()

    const project = migrateProjectToV2(
      ProjectSchema.parse({
        id,
        name: trimmedName,
        aspectRatio: input.aspectRatio,
        fps: metadata.fps || 30,
        sourceVideo: {
          path: destPath,
          durationSec: metadata.durationSec,
          width: metadata.width,
          height: metadata.height,
          cropOffsetX: 0,
        },
        createdAt: now,
        updatedAt: now,
      }),
    )

    await fs.writeFile(
      getProjectJsonPath(id),
      JSON.stringify(project, null, 2),
      'utf8',
    )

    return project
  } catch (err) {
    await fs.rm(projectDir, { recursive: true, force: true }).catch(() => {})
    throw err
  }
}

export async function updateProject(
  id: string,
  patch: UpdateProjectInput,
): Promise<Project | null> {
  const existing = await getProject(id)
  if (!existing) return null

  const validPatch = UpdateProjectInputSchema.parse(patch)

  const nextSourceVideo = validPatch.sourceVideo
    ? { ...existing.sourceVideo, ...validPatch.sourceVideo }
    : existing.sourceVideo

  const nextSources =
    validPatch.sources ??
    (validPatch.sourceVideo
      ? existing.sources.map((src) =>
          src.id === 'src-1'
            ? {
                ...src,
                path: nextSourceVideo.path,
                label: path.basename(nextSourceVideo.path),
                durationSec: nextSourceVideo.durationSec,
                width: nextSourceVideo.width,
                height: nextSourceVideo.height,
                cropOffsetX: nextSourceVideo.cropOffsetX,
              }
            : src,
        )
      : existing.sources)

  const nextVideoClips =
    validPatch.videoClips ??
    (validPatch.sourceVideo && nextSourceVideo.durationSec > 0
      ? existing.videoClips.map((clip) =>
          clip.id === 'clip-1' && clip.sourceEndSec === 0
            ? { ...clip, sourceEndSec: nextSourceVideo.durationSec }
            : clip,
        )
      : existing.videoClips)

  const updated = ProjectSchema.parse({
    ...existing,
    ...validPatch,
    sourceVideo: nextSourceVideo,
    sources: nextSources,
    videoClips: nextVideoClips,
    whisper: validPatch.whisper
      ? { ...existing.whisper, ...validPatch.whisper }
      : existing.whisper,
    silenceSettings: validPatch.silenceSettings
      ? { ...existing.silenceSettings, ...validPatch.silenceSettings }
      : existing.silenceSettings,
    captions: validPatch.captions
      ? { ...existing.captions, ...validPatch.captions }
      : existing.captions,
    updatedAt: new Date().toISOString(),
  })

  await fs.writeFile(
    getProjectJsonPath(id),
    JSON.stringify(updated, null, 2),
    'utf8',
  )

  return updated
}

export async function readRawAnalysis(id: string): Promise<RawAnalysis | null> {
  try {
    const raw = await fs.readFile(getRawAnalysisPath(id), 'utf8')
    return RawAnalysisSchema.parse(JSON.parse(raw))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null
    }
    throw err
  }
}

export async function writeRawAnalysis(
  id: string,
  analysis: RawAnalysis,
): Promise<RawAnalysis> {
  const validated = RawAnalysisSchema.parse(analysis)
  await fs.mkdir(getProjectDir(id), { recursive: true })
  await fs.writeFile(
    getRawAnalysisPath(id),
    JSON.stringify(validated, null, 2) + '\n',
    'utf8',
  )
  return validated
}

export async function readRawAnalysisForSource(
  id: string,
  sourceId: string,
): Promise<RawAnalysis | null> {
  try {
    const raw = await fs.readFile(
      getRawAnalysisPathForSource(id, sourceId),
      'utf8',
    )
    return RawAnalysisSchema.parse(JSON.parse(raw))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      if (sourceId === 'src-1') {
        return readRawAnalysis(id)
      }
      return null
    }
    throw err
  }
}

export async function writeRawAnalysisForSource(
  id: string,
  sourceId: string,
  analysis: RawAnalysis,
): Promise<RawAnalysis> {
  const validated = RawAnalysisSchema.parse(analysis)
  await fs.mkdir(getProjectDir(id), { recursive: true })
  await fs.writeFile(
    getRawAnalysisPathForSource(id, sourceId),
    JSON.stringify(validated, null, 2) + '\n',
    'utf8',
  )
  return validated
}

export async function readAllRawAnalyses(
  projectId: string,
  sourceIds: string[],
): Promise<Record<string, RawAnalysis>> {
  const uniqueIds = Array.from(new Set(sourceIds))
  const entries = await Promise.all(
    uniqueIds.map(async (sourceId) => {
      const analysis = await readRawAnalysisForSource(projectId, sourceId)
      return analysis ? ([sourceId, analysis] as const) : null
    }),
  )
  const result: Record<string, RawAnalysis> = {}
  for (const entry of entries) {
    if (entry) {
      result[entry[0]] = entry[1]
    }
  }
  return result
}

export async function readGlossary(): Promise<string> {
  try {
    return await fs.readFile(GLOSSARY_PATH, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return ''
    }
    throw err
  }
}

export async function writeGlossary(content: string): Promise<string> {
  await fs.mkdir(path.dirname(GLOSSARY_PATH), { recursive: true })
  const normalized =
    content.length > 0 && !content.endsWith('\n') ? `${content}\n` : content
  await fs.writeFile(GLOSSARY_PATH, normalized, 'utf8')
  return normalized
}

export function inferMediaKind(
  filename: string,
  mimeType?: string,
): MediaSourceKind {
  const ext = path.extname(filename).toLowerCase()
  if (VIDEO_EXTENSIONS.has(ext) || mimeType?.startsWith('video/')) {
    return 'video'
  }
  if (IMAGE_EXTENSIONS.has(ext) || mimeType?.startsWith('image/')) {
    return 'image'
  }
  if (AUDIO_EXTENSIONS.has(ext) || mimeType?.startsWith('audio/')) {
    return 'audio'
  }
  throw new Error(
    `Unsupported media file type "${ext || mimeType || 'unknown'}". Supported: video, image, and audio files.`,
  )
}

export async function probeMediaMetadata(
  filePath: string,
  kind: MediaSourceKind,
): Promise<{ durationSec: number; width: number; height: number }> {
  if (kind === 'video') {
    const meta = await probeVideoMetadata(filePath)
    return {
      durationSec: meta.durationSec,
      width: meta.width,
      height: meta.height,
    }
  }

  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        filePath,
      ],
      { timeout: 10_000 },
    )
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string }
      streams?: Array<{
        codec_type?: string
        width?: number
        height?: number
        duration?: string
      }>
    }

    if (kind === 'audio') {
      const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio')
      const durationRaw =
        parsed.format?.duration ?? audioStream?.duration ?? '0'
      const durationSec = Number.parseFloat(durationRaw)
      return {
        durationSec: Number.isFinite(durationSec) ? durationSec : 0,
        width: 0,
        height: 0,
      }
    }

    // image
    const videoStream = parsed.streams?.find((s) => s.codec_type === 'video')
    return {
      durationSec: 0,
      width: videoStream?.width ?? 0,
      height: videoStream?.height ?? 0,
    }
  } catch {
    return { durationSec: 0, width: 0, height: 0 }
  }
}

async function resolveUniqueMediaPath(
  mediaDir: string,
  originalName: string,
): Promise<string> {
  const ext = path.extname(originalName).toLowerCase()
  const baseName = path.basename(originalName, ext)
  const safeBase = slugify(baseName) || 'media'
  let candidate = path.join(mediaDir, `${safeBase}${ext}`)
  let counter = 2

  while (true) {
    try {
      await fs.access(candidate)
      candidate = path.join(mediaDir, `${safeBase}-${counter}${ext}`)
      counter += 1
    } catch {
      return candidate
    }
  }
}

export async function addMediaFileToProject(
  projectId: string,
  file: File,
): Promise<{ project: Project; source: MediaSource }> {
  const existing = await getProject(projectId)
  if (!existing) {
    throw new Error('Project not found')
  }
  if (!file || file.size === 0) {
    throw new Error('Please select a valid media file')
  }

  const originalName = file.name || 'media-upload'
  const kind = inferMediaKind(originalName, file.type)
  const mediaDir = getProjectMediaDir(projectId)
  await fs.mkdir(mediaDir, { recursive: true })

  const destPath = path.resolve(
    await resolveUniqueMediaPath(mediaDir, originalName),
  )

  try {
    const webStream = file.stream() as unknown as NodeReadableStream
    await pipeline(Readable.fromWeb(webStream), createWriteStream(destPath))

    const metadata = await probeMediaMetadata(destPath, kind)
    const sourceId = `src-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const source = MediaSourceSchema.parse({
      id: sourceId,
      label: path.basename(originalName),
      path: destPath,
      kind,
      durationSec: metadata.durationSec,
      width: metadata.width,
      height: metadata.height,
      cropOffsetX: 0,
    })

    const updated = await updateProject(projectId, {
      sources: [...existing.sources, source],
    })
    if (!updated) {
      throw new Error('Project not found')
    }

    return { project: updated, source }
  } catch (err) {
    await fs.rm(destPath, { force: true }).catch(() => {})
    throw err
  }
}

export async function removeMediaSource(
  projectId: string,
  sourceId: string,
): Promise<Project | null> {
  const existing = await getProject(projectId)
  if (!existing) return null

  const target = existing.sources.find((s) => s.id === sourceId)
  if (!target) return existing

  const mediaDir = path.resolve(getProjectMediaDir(projectId))
  const resolvedTarget = path.resolve(target.path)
  if (resolvedTarget.startsWith(mediaDir + path.sep)) {
    await fs.rm(resolvedTarget, { force: true }).catch(() => {})
  }

  return updateProject(projectId, {
    sources: existing.sources.filter((s) => s.id !== sourceId),
  })
}

export interface GlobalSfxItem {
  id: string
  name: string
  label: string
  path: string
  durationSec: number
  sizeBytes: number
}

export async function listGlobalSfx(): Promise<GlobalSfxItem[]> {
  let entries
  try {
    entries = await fs.readdir(GLOBAL_SFX_DIR, { withFileTypes: true })
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw err
  }

  const items: GlobalSfxItem[] = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const ext = path.extname(entry.name).toLowerCase()
    if (!AUDIO_EXTENSIONS.has(ext)) continue

    const fullPath = path.join(GLOBAL_SFX_DIR, entry.name)
    try {
      const [stat, meta] = await Promise.all([
        fs.stat(fullPath),
        probeMediaMetadata(fullPath, 'audio'),
      ])
      const base = path.basename(entry.name, ext)
      items.push({
        id: entry.name,
        name: entry.name,
        label: base.replace(/[-_]+/g, ' '),
        path: fullPath,
        durationSec: meta.durationSec,
        sizeBytes: stat.size,
      })
    } catch {
      // Skip unreadable SFX files
    }
  }

  return items.sort((a, b) => a.name.localeCompare(b.name))
}

export async function getGlobalSfxFilePath(name: string): Promise<string | null> {
  if (
    !name ||
    path.basename(name) !== name ||
    name.includes('..') ||
    !/^[a-z0-9._-]+$/i.test(name)
  ) {
    return null
  }
  const fullPath = path.join(GLOBAL_SFX_DIR, name)
  try {
    const stat = await fs.stat(fullPath)
    return stat.isFile() ? fullPath : null
  } catch {
    return null
  }
}
