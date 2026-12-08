import { promises as fs } from 'node:fs'
import path from 'node:path'

export type LogLevel = 'INFO' | 'WARN' | 'ERROR'

const LOG_DIR = path.resolve(process.cwd(), 'logs')
const LOG_FILE = path.join(LOG_DIR, 'app.log')

let dirReadyPromise: Promise<void> | null 
function ensureLogDir(): Promise<void> {
  if (!dirReadyPromise) {
    dirReadyPromise = fs.mkdir(LOG_DIR, { recursive: true }).then(() => {})
  }
  return dirReadyPromise
}

function formatLogLine(
  level: LogLevel,
  scope: string,
  message: string,
  meta?: Record<string, unknown>,
): string {
  const ts = new Date().toISOString()
  const metaStr =
    meta && Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : ''
  return `[${ts}] [${level}] [${scope}] ${message}${metaStr}`
}

function writeLog(
  level: LogLevel,
  scope: string,
  message: string,
  meta?: Record<string, unknown>,
): void {
  const line = formatLogLine(level, scope, message, meta)

  if (level === 'ERROR') {
    console.error(line)
  } else if (level === 'WARN') {
    console.warn(line)
  } else {
    console.log(line)
  }

  void ensureLogDir()
    .then(() => fs.appendFile(LOG_FILE, `${line}\n`, 'utf8'))
    .catch(() => {
      // Never crash the app if log file write fails
    })
}

export function logInfo(
  scope: string,
  message: string,
  meta?: Record<string, unknown>,
): void {
  writeLog('INFO', scope, message, meta)
}

export function logWarn(
  scope: string,
  message: string,
  meta?: Record<string, unknown>,
): void {
  writeLog('WARN', scope, message, meta)
}

export function logError(
  scope: string,
  message: string,
  meta?: Record<string, unknown>,
): void {
  writeLog('ERROR', scope, message, meta)
}

export function getLogFilePath(): string {
  return LOG_FILE
}
