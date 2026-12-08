import { createReadStream, promises as fs } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'

const MEDIA_MIME_TYPES: Record<string, string> = {
  // Video
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  // Image
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  // Audio
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
}

export function getMediaContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  return MEDIA_MIME_TYPES[ext] ?? 'application/octet-stream'
}

function parseRange(
  rangeHeader: string,
  fileSize: number,
): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim())
  if (!match) return null

  const [, startStr, endStr] = match
  if (startStr === '' && endStr === '') return null

  let start: number
  let end: number

  if (startStr === '') {
    const suffixLength = Number.parseInt(endStr, 10)
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null
    start = Math.max(0, fileSize - suffixLength)
    end = fileSize - 1
  } else {
    start = Number.parseInt(startStr, 10)
    end = endStr === '' ? fileSize - 1 : Number.parseInt(endStr, 10)
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end >= fileSize ||
    start > end
  ) {
    return null
  }

  return { start, end }
}

function streamFileRange(
  filePath: string,
  signal?: AbortSignal,
  start?: number,
  end?: number,
): ReadableStream<Uint8Array> {
  const nodeStream = createReadStream(
    filePath,
    start !== undefined && end !== undefined ? { start, end } : undefined,
  )
  const onAbort = () => {
    nodeStream.destroy()
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  nodeStream.once('close', () => {
    signal?.removeEventListener('abort', onAbort)
  })
  return Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>
}

export async function createMediaRangeResponse(
  filePath: string,
  request: Request,
  notFoundMessage = 'Media file not found on disk',
): Promise<Response> {
  let stat
  try {
    stat = await fs.stat(filePath)
  } catch {
    return new Response(notFoundMessage, { status: 404 })
  }

  if (!stat.isFile()) {
    return new Response(notFoundMessage, { status: 404 })
  }

  const fileSize = stat.size
  const contentType = getMediaContentType(filePath)
  const rangeHeader = request.headers.get('range')

  if (!rangeHeader) {
    return new Response(streamFileRange(filePath, request.signal), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(fileSize),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache',
      },
    })
  }

  const range = parseRange(rangeHeader, fileSize)
  if (!range) {
    return new Response('Requested Range Not Satisfiable', {
      status: 416,
      headers: {
        'Content-Range': `bytes */${fileSize}`,
      },
    })
  }

  const chunkSize = range.end - range.start + 1
  return new Response(
    streamFileRange(filePath, request.signal, range.start, range.end),
    {
    status: 206,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(chunkSize),
      'Content-Range': `bytes ${range.start}-${range.end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
    },
  })
}
