import { type CSSProperties, useMemo } from 'react'
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion'
import {
  buildCaptionChunks,
  type CaptionTimelineSegment,
  filterActiveWords,
  getActiveCaptionChunk,
  getActiveWordId,
  splitBiDiTokens,
} from '~/lib/captions'
import type { CaptionSettings, CutSegment, WordTimestamp } from '~/lib/schema'

const CAPTION_FONT_CSS = `@import url('https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800&family=IBM+Plex+Sans+Arabic:wght@500;600;700&display=swap');`

export interface CaptionOverlayProps {
  words: WordTimestamp[]
  cuts: CutSegment[]
  captions: CaptionSettings
  segments?: CaptionTimelineSegment[]
}

function getContrastTextColor(hexColor: string): string {
  const cleaned = hexColor.replace('#', '').trim()
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return '#09090b'
  }
  const r = parseInt(cleaned.slice(0, 2), 16)
  const g = parseInt(cleaned.slice(2, 4), 16)
  const b = parseInt(cleaned.slice(4, 6), 16)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.55 ? '#09090b' : '#ffffff'
}

function renderBiDiWord(text: string) {
  const tokens = splitBiDiTokens(text)
  return tokens.map((token, idx) =>
    token.dir === 'ltr' ? (
      <span
        key={idx}
        dir="ltr"
        style={{ unicodeBidi: 'isolate', display: 'inline-block' }}
      >
        {token.text}
      </span>
    ) : (
      <span key={idx}>{token.text}</span>
    ),
  )
}

function getWordStyle(
  preset: CaptionSettings['preset'],
  isActive: boolean,
  highlightColor: string,
  textColor: string,
): CSSProperties {
  if (preset === 'highlight-pill') {
    if (isActive) {
      return {
        backgroundColor: highlightColor,
        color: getContrastTextColor(highlightColor),
        padding: '0.08em 0.34em',
        borderRadius: '0.28em',
        boxShadow: '0 4px 14px rgba(0, 0, 0, 0.45)',
        fontWeight: 800,
        transform: 'scale(1.04)',
      }
    }
    return {
      color: textColor,
      padding: '0.08em 0.12em',
      textShadow: '0 2px 10px rgba(0, 0, 0, 0.9), 0 1px 3px rgba(0, 0, 0, 0.95)',
      fontWeight: 700,
    }
  }

  if (preset === 'minimal') {
    return {
      color: isActive ? highlightColor : textColor,
      opacity: isActive ? 1 : 0.92,
      fontWeight: isActive ? 700 : 600,
      textShadow: '0 2px 10px rgba(0, 0, 0, 0.78)',
    }
  }

  // 'bold-outline' (default)
  return {
    color: isActive ? highlightColor : textColor,
    fontWeight: 800,
    WebkitTextStroke: '3px rgba(0, 0, 0, 0.92)',
    paintOrder: 'stroke fill',
    textShadow:
      '0 4px 14px rgba(0, 0, 0, 0.88), 0 2px 4px rgba(0, 0, 0, 0.95)',
    transform: isActive ? 'scale(1.06)' : 'scale(1)',
  }
}

export function CaptionOverlay({
  words,
  cuts,
  captions,
  segments,
}: CaptionOverlayProps) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  const chunks = useMemo(() => {
    const activeWords = filterActiveWords(words, cuts)
    return buildCaptionChunks(activeWords, captions.wordsPerChunk, segments)
  }, [words, cuts, captions.wordsPerChunk, segments])

  if (!captions.enabled) {
    return null
  }

  const currentTimeSec = frame / fps
  const activeChunk = getActiveCaptionChunk(chunks, currentTimeSec)
  const activeWordId = activeChunk
    ? getActiveWordId(activeChunk, currentTimeSec)
    : null

  const topPercent = Math.max(5, Math.min(95, captions.positionY * 100))
  const fontStack = `"${captions.fontFamily}", "IBM Plex Sans Arabic", "Cairo", sans-serif`

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <style>{CAPTION_FONT_CSS}</style>
      {activeChunk && (
        <div
          style={{
            position: 'absolute',
            top: `${topPercent}%`,
            left: '6%',
            right: '6%',
            transform: 'translateY(-50%)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <div
            dir="rtl"
            style={{
              fontFamily: fontStack,
              fontSize: captions.fontSize,
              lineHeight: 1.35,
              textAlign: 'center',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'center',
              alignItems: 'center',
              gap: '0.26em',
              maxWidth: '100%',
            }}
          >
            {activeChunk.words.map((word) => {
              const isActive = word.id === activeWordId
              return (
                <span
                  key={word.id}
                  style={{
                    display: 'inline-block',
                    transition: 'transform 80ms ease-out, color 80ms ease-out',
                    ...getWordStyle(
                      captions.preset,
                      isActive,
                      captions.highlightColor,
                      captions.textColor,
                    ),
                  }}
                >
                  {renderBiDiWord(word.text)}
                </span>
              )
            })}
          </div>
        </div>
      )}
    </AbsoluteFill>
  )
}
