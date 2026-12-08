import { useMemo } from 'react'
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { z } from 'zod'
import { BiDiText, DIAGRAM_FONT_CSS, DIAGRAM_FONT_STACK } from './BiDiText'

export const FlowchartStepSchema = z.object({
  label: z.string(),
  detail: z.string().optional(),
})

export const FlowchartPropsSchema = z.object({
  title: z.string().default('Flowchart'),
  steps: z.array(FlowchartStepSchema).default([]),
  direction: z.enum(['vertical', 'horizontal']).default('vertical'),
})

export type FlowchartStep = z.infer<typeof FlowchartStepSchema>
export type FlowchartProps = z.infer<typeof FlowchartPropsSchema>

export const DEFAULT_FLOWCHART_PROPS: FlowchartProps = {
  title: 'خطوات تنفيذ الـ Request',
  direction: 'vertical',
  steps: [
    {
      label: 'استلام الـ Request',
      detail: 'التحقق من الـ JWT Token والصلاحيات',
    },
    {
      label: 'فحص الـ Cache',
      detail: 'قراءة البيانات من Redis لو موجودة',
    },
    {
      label: 'تحديث الـ Database',
      detail: 'حفظ النتيجة وإرجاع JSON Response',
    },
  ],
}

export function Flowchart({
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
    const result = FlowchartPropsSchema.safeParse(rawProps)
    if (!result.success) return DEFAULT_FLOWCHART_PROPS
    return {
      title: result.data.title || DEFAULT_FLOWCHART_PROPS.title,
      direction: result.data.direction,
      steps:
        result.data.steps.length > 0
          ? result.data.steps
          : DEFAULT_FLOWCHART_PROPS.steps,
    }
  }, [rawProps])

  const stepCount = parsed.steps.length
  const activeIndex = Math.min(
    stepCount - 1,
    Math.max(0, Math.floor((frame / totalFrames) * stepCount)),
  )

  const titleSpring = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 150 },
  })

  const isHorizontal = parsed.direction === 'horizontal'

  return (
    <div
      style={{
        width: '100%',
        maxWidth: 960,
        borderRadius: 24,
        border: '1px solid rgba(255, 255, 255, 0.14)',
        background:
          'linear-gradient(160deg, rgba(17, 24, 39, 0.94) 0%, rgba(9, 9, 11, 0.97) 100%)',
        boxShadow: '0 24px 60px rgba(0, 0, 0, 0.6)',
        padding: '24px 28px',
        display: 'flex',
        flexDirection: 'column',
        gap: 20,
        fontFamily: DIAGRAM_FONT_STACK,
      }}
    >
      <style>{DIAGRAM_FONT_CSS}</style>

      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
          paddingBottom: 14,
          opacity: titleSpring,
          transform: `translateY(${interpolate(titleSpring, [0, 1], [-10, 0])}px)`,
        }}
      >
        <span
          style={{
            fontSize: 13,
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: '#a78bfa',
            backgroundColor: 'rgba(167, 139, 250, 0.14)',
            border: '1px solid rgba(167, 139, 250, 0.35)',
            borderRadius: 999,
            padding: '4px 12px',
            flexShrink: 0,
          }}
        >
          Flowchart
        </span>
        <BiDiText
          as="h2"
          text={parsed.title}
          style={{
            margin: 0,
            fontSize: 28,
            fontWeight: 800,
            color: '#f8fafc',
            lineHeight: 1.25,
            textAlign: 'right',
          }}
        />
      </div>

      {/* Steps */}
      <div
        style={{
          display: 'flex',
          flexDirection: isHorizontal ? 'row' : 'column',
          alignItems: isHorizontal ? 'stretch' : 'stretch',
          justifyContent: 'center',
          gap: isHorizontal ? 10 : 12,
        }}
      >
        {parsed.steps.map((step, idx) => {
          const enterSpring = spring({
            frame: frame - idx * 6,
            fps,
            config: { damping: 14, stiffness: 160 },
          })
          const isActive = idx === activeIndex
          const isPast = idx < activeIndex

          const borderColor = isActive
            ? '#f59e0b'
            : isPast
              ? 'rgba(52, 211, 153, 0.55)'
              : 'rgba(255, 255, 255, 0.12)'

          const bgColor = isActive
            ? 'rgba(245, 158, 11, 0.14)'
            : 'rgba(24, 24, 27, 0.86)'

          return (
            <div
              key={idx}
              style={{
                display: 'flex',
                flexDirection: isHorizontal ? 'row' : 'column',
                alignItems: 'center',
                flex: isHorizontal ? 1 : undefined,
                gap: isHorizontal ? 10 : 10,
              }}
            >
              <div
                style={{
                  width: '100%',
                  flex: isHorizontal ? 1 : undefined,
                  display: 'flex',
                  flexDirection: isHorizontal ? 'column' : 'row',
                  alignItems: isHorizontal ? 'flex-end' : 'center',
                  justifyContent: 'space-between',
                  gap: 14,
                  padding: '16px 20px',
                  borderRadius: 16,
                  border: `2px solid ${borderColor}`,
                  backgroundColor: bgColor,
                  boxShadow: isActive
                    ? '0 0 28px rgba(245, 158, 11, 0.25)'
                    : '0 6px 18px rgba(0, 0, 0, 0.35)',
                  opacity: enterSpring,
                  transform: `scale(${
                    interpolate(enterSpring, [0, 1], [0.9, 1]) *
                    (isActive ? 1.02 : 1)
                  })`,
                }}
              >
                <div
                  dir="rtl"
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    textAlign: 'right',
                    order: isHorizontal ? 2 : 1,
                  }}
                >
                  <BiDiText
                    text={step.label}
                    style={{
                      fontSize: isHorizontal ? 20 : 22,
                      fontWeight: 800,
                      color: isActive ? '#fef3c7' : '#f8fafc',
                      lineHeight: 1.3,
                    }}
                  />
                  {step.detail && (
                    <BiDiText
                      text={step.detail}
                      style={{
                        fontSize: isHorizontal ? 14 : 16,
                        fontWeight: 500,
                        color: isActive ? '#fde68a' : '#a1a1aa',
                        lineHeight: 1.35,
                      }}
                    />
                  )}
                </div>

                {/* Step badge */}
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 18,
                    fontWeight: 800,
                    flexShrink: 0,
                    order: isHorizontal ? 1 : 2,
                    backgroundColor: isActive
                      ? '#f59e0b'
                      : isPast
                        ? '#10b981'
                        : 'rgba(63, 63, 70, 0.8)',
                    color: isActive || isPast ? '#09090b' : '#e4e4e7',
                  }}
                >
                  {idx + 1}
                </div>
              </div>

              {/* Connector Arrow */}
              {idx < stepCount - 1 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: isPast || isActive ? '#f59e0b' : '#52525b',
                    fontSize: 22,
                    fontWeight: 800,
                    opacity: enterSpring,
                    flexShrink: 0,
                  }}
                >
                  {isHorizontal ? '→' : '↓'}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
