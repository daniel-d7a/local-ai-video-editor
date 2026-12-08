import type { CSSProperties } from 'react'
import { splitBiDiTokens } from '~/lib/captions'

export const DIAGRAM_FONT_CSS = `@import url('https://fonts.googleapis.com/css2?family=Cairo:wght@600;700;800&family=IBM+Plex+Sans+Arabic:wght@500;600;700&family=JetBrains+Mono:wght@500;700&display=swap');`

export const DIAGRAM_FONT_STACK =
  '"IBM Plex Sans Arabic", "Cairo", system-ui, -apple-system, sans-serif'

export const DIAGRAM_MONO_STACK =
  '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, monospace'

export interface BiDiTextProps {
  text: string
  as?: 'span' | 'div' | 'p' | 'h2' | 'h3'
  dir?: 'rtl' | 'ltr' | 'auto'
  className?: string
  style?: CSSProperties
}

/**
 * Renders mixed Arabic (RTL) and English/numeric tech tokens (LTR) cleanly by
 * isolating `'ltr'` tokens with `unicode-bidi: isolate`.
 */
export function BiDiText({
  text,
  as: Tag = 'span',
  dir = 'rtl',
  className,
  style,
}: BiDiTextProps) {
  const tokens = splitBiDiTokens(text)

  return (
    <Tag
      dir={dir}
      className={className}
      style={{
        fontFamily: DIAGRAM_FONT_STACK,
        ...style,
      }}
    >
      {tokens.map((token, idx) =>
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
      )}
    </Tag>
  )
}
