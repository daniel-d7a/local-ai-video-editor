import { useMemo } from 'react'
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { z } from 'zod'
import {
  BiDiText,
  DIAGRAM_FONT_CSS,
  DIAGRAM_FONT_STACK,
  DIAGRAM_MONO_STACK,
} from './BiDiText'

export const CodeTypingPropsSchema = z.object({
  title: z.string().optional(),
  language: z.string().optional(),
  code: z.string().default(''),
})

export type CodeTypingProps = z.infer<typeof CodeTypingPropsSchema>

export const DEFAULT_CODE_TYPING_PROPS: CodeTypingProps = {
  title: 'مثال سريع بـ TypeScript',
  language: 'typescript',
  code: `async function fetchUser(id: string) {
  const res = await fetch(\`/api/users/\${id}\`)
  if (!res.ok) throw new Error('Failed')
  return res.json()
}`,
}

export function CodeTyping({
  rawProps,
  durationInFrames,
}: {
  rawProps: Record<string, unknown>
  durationInFrames?: number
}) {
  const frame = useCurrentFrame()
  const videoConfig = useVideoConfig()
  const fps = videoConfig.fps
  const totalFrames = Math.max(1, durationInFrames ?? videoConfig.durationInFrames)

  const parsed = useMemo(() => {
    const result = CodeTypingPropsSchema.safeParse(rawProps)
    if (!result.success) return DEFAULT_CODE_TYPING_PROPS
    return {
      title: result.data.title ?? DEFAULT_CODE_TYPING_PROPS.title,
      language: result.data.language ?? DEFAULT_CODE_TYPING_PROPS.language,
      code: result.data.code || DEFAULT_CODE_TYPING_PROPS.code,
    }
  }, [rawProps])

  const cardSpring = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 160 },
  })

  const fullCode = parsed.code
  const typingStart = 6
  const typingEnd = Math.max(typingStart + 10, Math.round(totalFrames * 0.72))
  const typedChars = Math.floor(
    interpolate(frame, [typingStart, typingEnd], [0, fullCode.length], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    }),
  )

  const visibleCode = fullCode.slice(0, typedChars)
  const visibleLines = visibleCode.split('\n')
  const totalLines = fullCode.split('\n').length
  const isTypingDone = typedChars >= fullCode.length
  const showCursor = !isTypingDone || Math.floor(frame / Math.max(1, Math.round(fps * 0.45))) % 2 === 0

  return (
    <div
      style={{
        width: '100%',
        maxWidth: 960,
        borderRadius: 22,
        border: '1px solid rgba(255, 255, 255, 0.14)',
        backgroundColor: '#0d1117',
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.68)',
        overflow: 'hidden',
        opacity: cardSpring,
        transform: `translateY(${interpolate(cardSpring, [0, 1], [14, 0])}px)`,
        fontFamily: DIAGRAM_FONT_STACK,
      }}
    >
      <style>{DIAGRAM_FONT_CSS}</style>

      {/* IDE / Terminal Title Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '14px 20px',
          backgroundColor: '#161b22',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ display: 'flex', gap: 7 }}>
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: '50%',
                backgroundColor: '#ef4444',
              }}
            />
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: '50%',
                backgroundColor: '#f59e0b',
              }}
            />
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: '50%',
                backgroundColor: '#22c55e',
              }}
            />
          </div>
          {parsed.language && (
            <span
              dir="ltr"
              style={{
                fontFamily: DIAGRAM_MONO_STACK,
                fontSize: 12,
                fontWeight: 700,
                color: '#79c0ff',
                backgroundColor: 'rgba(56, 139, 253, 0.14)',
                border: '1px solid rgba(56, 139, 253, 0.3)',
                borderRadius: 6,
                padding: '2px 8px',
                textTransform: 'uppercase',
              }}
            >
              {parsed.language}
            </span>
          )}
        </div>

        {parsed.title && (
          <BiDiText
            text={parsed.title}
            style={{
              fontSize: 19,
              fontWeight: 700,
              color: '#e6edf3',
              textAlign: 'right',
            }}
          />
        )}
      </div>

      {/* Code Area (strictly LTR) */}
      <div
        dir="ltr"
        style={{
          padding: '20px 24px',
          fontFamily: DIAGRAM_MONO_STACK,
          fontSize: 21,
          lineHeight: 1.6,
          color: '#e6edf3',
          textAlign: 'left',
          minHeight: Math.min(420, Math.max(140, totalLines * 36 + 40)),
          whiteSpace: 'pre',
          overflow: 'hidden',
        }}
      >
        {visibleLines.map((line, lineIdx) => {
          const isLastVisibleLine = lineIdx === visibleLines.length - 1
          return (
            <div
              key={lineIdx}
              style={{
                display: 'flex',
                alignItems: 'baseline',
                gap: 18,
                backgroundColor:
                  isLastVisibleLine && !isTypingDone
                    ? 'rgba(56, 139, 253, 0.08)'
                    : 'transparent',
                borderRadius: 6,
                padding: '0 6px',
              }}
            >
              <span
                style={{
                  width: 30,
                  textAlign: 'right',
                  color: '#484f58',
                  fontSize: 16,
                  userSelect: 'none',
                  flexShrink: 0,
                }}
              >
                {lineIdx + 1}
              </span>
              <span style={{ flex: 1, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {line}
                {isLastVisibleLine && showCursor && (
                  <span
                    style={{
                      display: 'inline-block',
                      width: 10,
                      height: '1.05em',
                      backgroundColor: '#f59e0b',
                      verticalAlign: 'text-bottom',
                      marginLeft: 2,
                      borderRadius: 2,
                    }}
                  />
                )}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
