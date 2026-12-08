import { useMemo } from 'react'
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { z } from 'zod'
import { BiDiText, DIAGRAM_FONT_CSS, DIAGRAM_FONT_STACK } from './BiDiText'

export const ArchitectureNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  sublabel: z.string().optional(),
  color: z.string().optional(),
})

export const ArchitectureConnectionSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
})

export const ArchitectureBoxesPropsSchema = z.object({
  title: z.string().default('Architecture'),
  nodes: z.array(ArchitectureNodeSchema).default([]),
  connections: z.array(ArchitectureConnectionSchema).default([]),
})

export type ArchitectureNode = z.infer<typeof ArchitectureNodeSchema>
export type ArchitectureConnection = z.infer<typeof ArchitectureConnectionSchema>
export type ArchitectureBoxesProps = z.infer<typeof ArchitectureBoxesPropsSchema>

export const DEFAULT_ARCHITECTURE_PROPS: ArchitectureBoxesProps = {
  title: 'الـ Architecture الأساسية للنظام',
  nodes: [
    {
      id: 'client',
      label: 'Frontend App',
      sublabel: 'React + TypeScript',
      color: '#38bdf8',
    },
    {
      id: 'api',
      label: 'API Gateway',
      sublabel: 'Auth & Rate Limit',
      color: '#f59e0b',
    },
    {
      id: 'db',
      label: 'Database',
      sublabel: 'PostgreSQL + Cache',
      color: '#34d399',
    },
  ],
  connections: [
    { from: 'client', to: 'api', label: 'HTTPS' },
    { from: 'api', to: 'db', label: 'SQL' },
  ],
}

const LOGICAL_W = 1000
const LOGICAL_H = 560

interface NodeRect {
  x: number
  y: number
  w: number
  h: number
  cx: number
  cy: number
}

const NODE_COLORS = ['#38bdf8', '#f59e0b', '#34d399', '#a78bfa', '#fb7185']

function computeNodeLayout(nodes: ArchitectureNode[]): Map<string, NodeRect> {
  const map = new Map<string, NodeRect>()
  const count = nodes.length
  if (count === 0) return map

  const cols = count <= 3 ? count : Math.min(3, Math.ceil(Math.sqrt(count)))
  const rows = Math.ceil(count / cols)

  const padX = 56
  const padY = 44
  const gapX = cols > 1 ? 76 : 0
  const gapY = rows > 1 ? 68 : 0

  const availW = LOGICAL_W - padX * 2 - gapX * (cols - 1)
  const availH = LOGICAL_H - padY * 2 - gapY * (rows - 1)
  const nodeW = Math.min(280, availW / cols)
  const nodeH = Math.min(170, Math.max(106, availH / rows))

  const totalGridH = rows * nodeH + (rows - 1) * gapY
  const startY = (LOGICAL_H - totalGridH) / 2

  nodes.forEach((node, index) => {
    const row = Math.floor(index / cols)
    const col = index % cols
    const itemsInRow = row === rows - 1 ? count - row * cols : cols
    const rowW = itemsInRow * nodeW + (itemsInRow - 1) * gapX
    const rowStartX = (LOGICAL_W - rowW) / 2

    const x = rowStartX + col * (nodeW + gapX)
    const y = startY + row * (nodeH + gapY)
    map.set(node.id, {
      x,
      y,
      w: nodeW,
      h: nodeH,
      cx: x + nodeW / 2,
      cy: y + nodeH / 2,
    })
  })

  return map
}

function getEdgePoints(from: NodeRect, to: NodeRect) {
  const dx = to.cx - from.cx
  const dy = to.cy - from.cy

  if (Math.abs(dx) >= Math.abs(dy)) {
    const sign = dx >= 0 ? 1 : -1
    return {
      x1: from.cx + sign * (from.w / 2),
      y1: from.cy,
      x2: to.cx - sign * (to.w / 2),
      y2: to.cy,
    }
  }

  const sign = dy >= 0 ? 1 : -1
  return {
    x1: from.cx,
    y1: from.cy + sign * (from.h / 2),
    x2: to.cx,
    y2: to.cy - sign * (to.h / 2),
  }
}

export function ArchitectureBoxes({
  rawProps,
}: {
  rawProps: Record<string, unknown>
}) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  const parsed = useMemo(() => {
    const result = ArchitectureBoxesPropsSchema.safeParse(rawProps)
    if (!result.success) return DEFAULT_ARCHITECTURE_PROPS
    return {
      title: result.data.title || DEFAULT_ARCHITECTURE_PROPS.title,
      nodes:
        result.data.nodes.length > 0
          ? result.data.nodes
          : DEFAULT_ARCHITECTURE_PROPS.nodes,
      connections: result.data.connections,
    }
  }, [rawProps])

  const layout = useMemo(() => computeNodeLayout(parsed.nodes), [parsed.nodes])
  const nodeIndexById = useMemo(() => {
    const map = new Map<string, number>()
    parsed.nodes.forEach((n, idx) => map.set(n.id, idx))
    return map
  }, [parsed.nodes])

  const titleSpring = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 150 },
  })

  return (
    <div
      style={{
        width: '100%',
        maxWidth: 960,
        borderRadius: 24,
        border: '1px solid rgba(255, 255, 255, 0.14)',
        background:
          'linear-gradient(155deg, rgba(15, 23, 42, 0.94) 0%, rgba(9, 9, 11, 0.96) 100%)',
        boxShadow: '0 24px 60px rgba(0, 0, 0, 0.6)',
        padding: '24px 28px',
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
        fontFamily: DIAGRAM_FONT_STACK,
        overflow: 'hidden',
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
          transform: `translateY(${interpolate(titleSpring, [0, 1], [-12, 0])}px)`,
        }}
      >
        <span
          style={{
            fontSize: 13,
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: '#38bdf8',
            backgroundColor: 'rgba(56, 189, 248, 0.12)',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            borderRadius: 999,
            padding: '4px 12px',
            flexShrink: 0,
          }}
        >
          Architecture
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

      {/* Diagram Canvas */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          aspectRatio: `${LOGICAL_W} / ${LOGICAL_H}`,
          backgroundImage:
            'radial-gradient(rgba(148, 163, 184, 0.16) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
          borderRadius: 16,
          backgroundColor: 'rgba(2, 6, 23, 0.55)',
          border: '1px solid rgba(255, 255, 255, 0.07)',
        }}
      >
        {/* Animated SVG Connections */}
        <svg
          viewBox={`0 0 ${LOGICAL_W} ${LOGICAL_H}`}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          }}
        >
          <defs>
            <marker
              id="arch-arrowhead"
              markerWidth="10"
              markerHeight="8"
              refX="8"
              refY="4"
              orient="auto"
            >
              <polygon points="0 0, 10 4, 0 8" fill="#fbbf24" />
            </marker>
          </defs>

          {parsed.connections.map((conn, idx) => {
            const fromRect = layout.get(conn.from)
            const toRect = layout.get(conn.to)
            if (!fromRect || !toRect) return null

            const fromIdx = nodeIndexById.get(conn.from) ?? 0
            const toIdx = nodeIndexById.get(conn.to) ?? 0
            const startFrame = Math.max(fromIdx, toIdx) * 6 + 10
            const progress = interpolate(
              frame,
              [startFrame, startFrame + 14],
              [0, 1],
              { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
            )

            const { x1, y1, x2, y2 } = getEdgePoints(fromRect, toRect)
            const length = Math.hypot(x2 - x1, y2 - y1)
            const dashOffset = length * (1 - progress)
            const mx = (x1 + x2) / 2
            const my = (y1 + y2) / 2

            return (
              <g key={`${conn.from}-${conn.to}-${idx}`} opacity={progress > 0.02 ? 1 : 0}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="#fbbf24"
                  strokeWidth={3.5}
                  strokeDasharray={length}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                  markerEnd={progress > 0.85 ? 'url(#arch-arrowhead)' : undefined}
                />
                {conn.label && progress > 0.5 && (
                  <g
                    opacity={interpolate(progress, [0.5, 1], [0, 1], {
                      extrapolateLeft: 'clamp',
                      extrapolateRight: 'clamp',
                    })}
                  >
                    <rect
                      x={mx - 42}
                      y={my - 14}
                      width={84}
                      height={26}
                      rx={8}
                      fill="#09090b"
                      stroke="rgba(251, 191, 36, 0.5)"
                      strokeWidth={1.5}
                    />
                    <text
                      x={mx}
                      y={my + 4}
                      textAnchor="middle"
                      fill="#fde68a"
                      fontSize={13}
                      fontWeight={700}
                      fontFamily={DIAGRAM_FONT_STACK}
                    >
                      {conn.label}
                    </text>
                  </g>
                )}
              </g>
            )
          })}
        </svg>

        {/* Animated Node Boxes */}
        {parsed.nodes.map((node, idx) => {
          const rect = layout.get(node.id)
          if (!rect) return null

          const accent = node.color || NODE_COLORS[idx % NODE_COLORS.length]
          const nodeSpring = spring({
            frame: frame - idx * 6,
            fps,
            config: { damping: 13, stiffness: 170 },
          })

          return (
            <div
              key={node.id}
              style={{
                position: 'absolute',
                left: `${(rect.x / LOGICAL_W) * 100}%`,
                top: `${(rect.y / LOGICAL_H) * 100}%`,
                width: `${(rect.w / LOGICAL_W) * 100}%`,
                height: `${(rect.h / LOGICAL_H) * 100}%`,
                transform: `scale(${interpolate(nodeSpring, [0, 1], [0.78, 1])})`,
                opacity: nodeSpring,
                borderRadius: 16,
                border: `2px solid ${accent}`,
                background:
                  'linear-gradient(180deg, rgba(24, 24, 27, 0.96) 0%, rgba(9, 9, 11, 0.98) 100%)',
                boxShadow: `0 12px 30px rgba(0, 0, 0, 0.5), 0 0 24px ${accent}26`,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '10px 14px',
                textAlign: 'center',
                gap: 6,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: 4,
                  backgroundColor: accent,
                }}
              />
              <BiDiText
                text={node.label}
                style={{
                  fontSize: 22,
                  fontWeight: 800,
                  color: '#ffffff',
                  lineHeight: 1.25,
                }}
              />
              {node.sublabel && (
                <BiDiText
                  text={node.sublabel}
                  style={{
                    fontSize: 15,
                    fontWeight: 500,
                    color: '#a1a1aa',
                    lineHeight: 1.3,
                  }}
                />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
