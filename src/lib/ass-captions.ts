import {
  buildCaptionChunks,
  type CaptionTimelineSegment,
  filterActiveWords,
  splitBiDiTokens,
} from './captions'
import type { CaptionSettings, CutSegment, WordTimestamp } from './schema'

function formatAssTime(sec: number): string {
  const clamped = Math.max(0, sec)
  const hours = Math.floor(clamped / 3600)
  const minutes = Math.floor((clamped % 3600) / 60)
  const seconds = Math.floor(clamped % 60)
  const centiseconds = Math.min(99, Math.floor((clamped - Math.floor(clamped)) * 100))
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`
}

/**
 * Convert #RRGGBB hex color to ASS &HAABBGGRR format.
 */
function hexToAssColor(hex: string, alphaHex = '00'): string {
  const cleaned = hex.replace('#', '').trim()
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `&H${alphaHex}FFFFFF`
  }
  const r = cleaned.slice(0, 2).toUpperCase()
  const g = cleaned.slice(2, 4).toUpperCase()
  const b = cleaned.slice(4, 6).toUpperCase()
  return `&H${alphaHex}${b}${g}${r}`
}

function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
}

function formatBiDiWordForAss(text: string): string {
  const tokens = splitBiDiTokens(text)
  return tokens
    .map((t) =>
      t.dir === 'ltr'
        ? `\u2066${escapeAssText(t.text)}\u2069`
        : escapeAssText(t.text),
    )
    .join('')
}

export function buildAssSubtitles({
  words,
  cuts,
  captions,
  segments,
  width,
  height,
}: {
  words: WordTimestamp[]
  cuts: CutSegment[]
  captions: CaptionSettings
  segments?: CaptionTimelineSegment[]
  width: number
  height: number
}): string {
  const activeWords = filterActiveWords(words, cuts)
  const chunks = buildCaptionChunks(activeWords, captions.wordsPerChunk, segments)

  const primaryColor = hexToAssColor(captions.textColor, '00')
  const highlightAss = hexToAssColor(captions.highlightColor, '00')
  const outlineColor =
    captions.preset === 'highlight-pill' ? '&H8009090B' : '&H0009090B'
  const backColor =
    captions.preset === 'highlight-pill' ? '&H9909090B' : '&H80000000'
  const borderStyle = captions.preset === 'highlight-pill' ? 3 : 1
  const outlineWidth =
    captions.preset === 'bold-outline'
      ? 4
      : captions.preset === 'highlight-pill'
        ? 8
        : 2
  const shadowDepth = captions.preset === 'minimal' ? 2 : 1

  const marginV = Math.max(
    24,
    Math.round((1 - Math.max(0.1, Math.min(0.95, captions.positionY))) * height),
  )
  const fontSize = Math.max(24, Math.round(captions.fontSize * 0.95))

  const fontName = captions.fontFamily || 'IBM Plex Sans Arabic'
  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 1',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${fontName},${fontSize},${primaryColor},${highlightAss},${outlineColor},${backColor},-1,0,0,0,100,100,0,0,${borderStyle},${outlineWidth},${shadowDepth},2,48,48,${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ]

  const events: string[] = []

  for (const chunk of chunks) {
    if (chunk.words.length === 0) continue

    for (let i = 0; i < chunk.words.length; i++) {
      const activeWord = chunk.words[i]
      const segStart = i === 0 ? chunk.startSec : activeWord.startSec
      const nextWord = chunk.words[i + 1]
      const segEnd = nextWord ? nextWord.startSec : chunk.endSec

      if (segEnd <= segStart) continue

      const lineBody = chunk.words
        .map((w, idx) => {
          const formatted = formatBiDiWordForAss(w.text)
          if (idx === i) {
            return `{\\c${highlightAss}}${formatted}{\\c${primaryColor}}`
          }
          return formatted
        })
        .join(' ')

      // Wrap line in RLE + PDF so libass shapes RTL Arabic + isolated LTR English tokens cleanly
      const rtlLine = `\u202B${lineBody}\u202C`
      events.push(
        `Dialogue: 0,${formatAssTime(segStart)},${formatAssTime(segEnd)},Default,,0,0,0,,${rtlLine}`,
      )
    }
  }

  return [...header, ...events, ''].join('\n')
}
