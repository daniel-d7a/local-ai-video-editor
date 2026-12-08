import { useMemo } from 'react'
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { z } from 'zod'
import { BiDiText, DIAGRAM_FONT_CSS, DIAGRAM_FONT_STACK } from './BiDiText'

export const CalloutCardPropsSchema = z.object({
  stat: z.string().default('10x'),
  label: z.string().default('Key Takeaway'),
  subtext: z.string().optional(),
  accentColor: z.string().optional(),
})

export type CalloutCardProps = z.infer<typeof CalloutCardPropsSchema>

export const DEFAULT_CALLOUT_PROPS: CalloutCardProps = {
  stat: '10x أسرع',
  label: 'تحسن في سرعة الـ Build باستخدام Vite',
  subtext: 'مقارنة بـ Webpack في المشاريع المتوسطة والكبيرة',
  accentColor: '#f59e0b',
}

export function CalloutCard({
  rawProps,
}: {
  rawProps: Record<string, unknown>
}) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  const parsed = useMemo(() => {
    const result = CalloutCardPropsSchema.safeParse(rawProps)
    if (!result.success) return DEFAULT_CALLOUT_PROPS
    return {
      stat: result.data.stat || DEFAULT_CALLOUT_PROPS.stat,
      label: result.data.label || DEFAULT_CALLOUT_PROPS.label,
      subtext: result.data.subtext,
      accentColor: result.data.accentColor || '#f59e0b',
    }
  }, [rawProps])

  const cardSpring = spring({
    frame,
    fps,
    config: { damping: 12, stiffness: 165 },
  })
  const statSpring = spring({
    frame: frame - 4,
    fps,
    config: { damping: 11, stiffness: 180 },
  })
  const textSpring = spring({
    frame: frame - 8,
    fps,
    config: { damping: 15, stiffness: 150 },
  })

  const accent = parsed.accentColor

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        maxWidth: 820,
        borderRadius: 28,
        border: `2px solid ${accent}88`,
        background:
          'linear-gradient(145deg, rgba(24, 24, 27, 0.96) 0%, rgba(9, 9, 11, 0.98) 100%)',
        boxShadow: `0 24px 64px rgba(0, 0, 0, 0.65), 0 0 48px ${accent}2e`,
        padding: '36px 40px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        gap: 14,
        overflow: 'hidden',
        opacity: cardSpring,
        transform: `scale(${interpolate(cardSpring, [0, 1], [0.85, 1])})`,
        fontFamily: DIAGRAM_FONT_STACK,
      }}
    >
      <style>{DIAGRAM_FONT_CSS}</style>

      {/* Top accent bar */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 6,
          backgroundColor: accent,
        }}
      />

      {/* Subtle radial glow */}
      <div
        style={{
          position: 'absolute',
          top: -80,
          width: 340,
          height: 180,
          borderRadius: '50%',
          backgroundColor: accent,
          opacity: 0.14,
          filter: 'blur(48px)',
          pointerEvents: 'none',
        }}
      />

      <div
        style={{
          transform: `scale(${interpolate(statSpring, [0, 1], [0.75, 1])})`,
          opacity: statSpring,
        }}
      >
        <BiDiText
          text={parsed.stat}
          style={{
            fontSize: 64,
            fontWeight: 800,
            color: accent,
            lineHeight: 1.15,
            textShadow: `0 4px 24px ${accent}44`,
          }}
        />
      </div>

      <div
        style={{
          opacity: textSpring,
          transform: `translateY(${interpolate(textSpring, [0, 1], [12, 0])}px)`,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          alignItems: 'center',
        }}
      >
        <BiDiText
          text={parsed.label}
          style={{
            fontSize: 30,
            fontWeight: 800,
            color: '#fafafa',
            lineHeight: 1.35,
          }}
        />

        {parsed.subtext && (
          <BiDiText
            text={parsed.subtext}
            style={{
              fontSize: 20,
              fontWeight: 500,
              color: '#a1a1aa',
              lineHeight: 1.4,
              maxWidth: 680,
            }}
          />
        )}
      </div>
    </div>
  )
}
