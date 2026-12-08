import type { CSSProperties, ReactNode } from 'react'
import {
  AbsoluteFill,
  Img,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion'
import { BiDiText, DiagramTemplateRenderer } from '~/components/diagrams'
import { DIAGRAM_FONT_CSS, DIAGRAM_FONT_STACK } from '~/components/diagrams/BiDiText'
import { resolveAnchoredTime } from '~/lib/anchoring'
import type { TimelineSegment } from '~/lib/cuts'
import type {
  EntranceAnimation,
  MediaSource,
  VisualOverlayItem,
  WordTimestamp,
} from '~/lib/schema'

export interface VisualOverlayRendererProps {
  visualOverlays: VisualOverlayItem[]
  words: WordTimestamp[]
  editedSegments: TimelineSegment[]
  totalDurationSec: number
  sources: MediaSource[]
  projectId: string
  mediaBaseUrl?: string
  isExport?: boolean
}

function useEntranceAnimationStyle(
  animation: EntranceAnimation,
): { opacity: number; transform: string } {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  if (animation === 'none') {
    return { opacity: 1, transform: 'none' }
  }

  if (animation === 'fade') {
    const fadeFrames = Math.max(1, Math.round(fps * 0.28))
    const opacity = interpolate(frame, [0, fadeFrames], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    })
    return { opacity, transform: 'none' }
  }

  if (animation === 'slide') {
    const progress = spring({
      frame,
      fps,
      config: { damping: 16, stiffness: 150 },
    })
    const translateY = interpolate(progress, [0, 1], [38, 0])
    return {
      opacity: progress,
      transform: `translateY(${translateY}px)`,
    }
  }

  // 'pop' (default)
  const progress = spring({
    frame,
    fps,
    config: { damping: 13, stiffness: 180 },
  })
  const scale = interpolate(progress, [0, 1], [0.82, 1])
  return {
    opacity: progress,
    transform: `scale(${scale})`,
  }
}

function PlaceholderCard({ item }: { item: VisualOverlayItem }) {
  const prompt = item.placeholder?.prompt?.trim() || 'Visual placeholder'
  const suggestedKind = item.placeholder?.suggestedKind ?? 'image'

  return (
    <div
      style={{
        width: '100%',
        maxWidth: 780,
        borderRadius: 24,
        border: '3px dashed rgba(251, 191, 36, 0.75)',
        backgroundColor: 'rgba(24, 24, 27, 0.9)',
        boxShadow: '0 20px 50px rgba(0, 0, 0, 0.55)',
        padding: '32px 36px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        gap: 14,
        fontFamily: DIAGRAM_FONT_STACK,
      }}
    >
      <style>{DIAGRAM_FONT_CSS}</style>
      <span
        style={{
          fontSize: 13,
          fontWeight: 800,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: '#fbbf24',
          backgroundColor: 'rgba(251, 191, 36, 0.14)',
          border: '1px solid rgba(251, 191, 36, 0.4)',
          borderRadius: 999,
          padding: '4px 14px',
        }}
      >
        {suggestedKind === 'broll' ? 'B-Roll Placeholder' : 'Image Placeholder'}
      </span>

      <BiDiText
        text={prompt}
        style={{
          fontSize: 26,
          fontWeight: 700,
          color: '#fafafa',
          lineHeight: 1.35,
        }}
      />

      <span
        style={{
          fontSize: 15,
          fontWeight: 600,
          color: '#a1a1aa',
        }}
      >
        Placeholder — Replace in Inspector
      </span>
    </div>
  )
}

function OverlayItemContent({
  item,
  projectId,
  sources,
  durationInFrames,
  mediaBaseUrl = '',
}: {
  item: VisualOverlayItem
  projectId: string
  sources: MediaSource[]
  durationInFrames: number
  mediaBaseUrl?: string
}) {
  const anim = useEntranceAnimationStyle(item.animation)

  let innerContent: ReactNode = null

  if (item.kind === 'diagram') {
    const template = item.diagram?.template ?? 'callout'
    const props = (item.diagram?.props ?? {}) as Record<string, unknown>
    innerContent = (
      <DiagramTemplateRenderer
        template={template}
        props={props}
        durationInFrames={durationInFrames}
      />
    )
  } else if (item.kind === 'image') {
    const hasSource =
      Boolean(item.mediaSourceId) &&
      (sources.length === 0 || sources.some((s) => s.id === item.mediaSourceId))

    if (item.mediaSourceId && hasSource) {
      innerContent = (
        <div
          style={{
            width: '100%',
            maxWidth: 920,
            maxHeight: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 20,
            overflow: 'hidden',
            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.6)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            backgroundColor: 'rgba(9, 9, 11, 0.7)',
          }}
        >
          <Img
            src={`${mediaBaseUrl}/api/projects/${projectId}/media/${item.mediaSourceId}`}
            style={{
              width: '100%',
              height: '100%',
              maxHeight: item.layout === 'top-half-split' ? '42vh' : '78vh',
              objectFit: 'contain',
              display: 'block',
            }}
          />
        </div>
      )
    } else {
      innerContent = <PlaceholderCard item={item} />
    }
  } else {
    innerContent = <PlaceholderCard item={item} />
  }

  const animWrapperStyle: CSSProperties = {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    opacity: anim.opacity,
    transform: anim.transform === 'none' ? undefined : anim.transform,
  }

  if (item.layout === 'full-screen') {
    return (
      <AbsoluteFill
        style={{
          backgroundColor: 'rgba(9, 9, 11, 0.78)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '5%',
          pointerEvents: 'none',
        }}
      >
        <div style={animWrapperStyle}>{innerContent}</div>
      </AbsoluteFill>
    )
  }

  if (item.layout === 'top-half-split') {
    return (
      <AbsoluteFill style={{ pointerEvents: 'none' }}>
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: '48%',
            padding: '4% 5%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background:
              'linear-gradient(180deg, rgba(9, 9, 11, 0.86) 0%, rgba(9, 9, 11, 0.65) 85%, rgba(9, 9, 11, 0) 100%)',
          }}
        >
          <div style={{ ...animWrapperStyle, maxHeight: '100%' }}>
            {innerContent}
          </div>
        </div>
      </AbsoluteFill>
    )
  }

  // 'floating-card'
  const posYPercent = Math.max(8, Math.min(92, (item.positionY ?? 0.35) * 100))
  const cardScale = item.scale ?? 1

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div
        style={{
          position: 'absolute',
          top: `${posYPercent}%`,
          left: '6%',
          right: '6%',
          transform: `translateY(-50%) scale(${cardScale})`,
          transformOrigin: 'center center',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div style={animWrapperStyle}>{innerContent}</div>
      </div>
    </AbsoluteFill>
  )
}

export function VisualOverlayRenderer({
  visualOverlays,
  words,
  editedSegments,
  totalDurationSec,
  sources,
  projectId,
  mediaBaseUrl = '',
  isExport = false,
}: VisualOverlayRendererProps) {
  const { fps } = useVideoConfig()

  if (!visualOverlays || visualOverlays.length === 0) {
    return null
  }

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {visualOverlays.map((item) => {
        if (item.kind === 'placeholder' && isExport) {
          return null
        }

        const resolved = resolveAnchoredTime(
          item,
          words,
          editedSegments,
          totalDurationSec,
        )

        if (resolved.endSec <= resolved.startSec) {
          return null
        }

        const fromFrame = Math.max(0, Math.round(resolved.startSec * fps))
        const endFrame = Math.max(
          fromFrame + 1,
          Math.round(resolved.endSec * fps),
        )
        const durationInFrames = Math.max(1, endFrame - fromFrame)

        return (
          <Sequence
            key={item.id}
            from={fromFrame}
            durationInFrames={durationInFrames}
          >
            <OverlayItemContent
              item={item}
              projectId={projectId}
              sources={sources}
              durationInFrames={durationInFrames}
              mediaBaseUrl={mediaBaseUrl}
            />
          </Sequence>
        )
      })}
    </AbsoluteFill>
  )
}
