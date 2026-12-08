import { createElement } from 'react'
import type { DiagramTemplateId, JsonValue } from '~/lib/schema'
import {
  ArchitectureBoxes,
  ArchitectureBoxesPropsSchema,
  DEFAULT_ARCHITECTURE_PROPS,
} from './ArchitectureBoxes'
import {
  CalloutCard,
  CalloutCardPropsSchema,
  DEFAULT_CALLOUT_PROPS,
} from './CalloutCard'
import {
  CodeTyping,
  CodeTypingPropsSchema,
  DEFAULT_CODE_TYPING_PROPS,
} from './CodeTyping'
import {
  DEFAULT_FLOWCHART_PROPS,
  Flowchart,
  FlowchartPropsSchema,
} from './Flowchart'

export { BiDiText, type BiDiTextProps } from './BiDiText'
export {
  ArchitectureBoxes,
  ArchitectureBoxesPropsSchema,
  type ArchitectureBoxesProps,
} from './ArchitectureBoxes'
export {
  Flowchart,
  FlowchartPropsSchema,
  type FlowchartProps,
} from './Flowchart'
export {
  CodeTyping,
  CodeTypingPropsSchema,
  type CodeTypingProps,
} from './CodeTyping'
export {
  CalloutCard,
  CalloutCardPropsSchema,
  type CalloutCardProps,
} from './CalloutCard'

export interface DiagramTemplateMeta {
  id: DiagramTemplateId
  label: string
  description: string
  accentColor: string
}

export const DIAGRAM_TEMPLATES: DiagramTemplateMeta[] = [
  {
    id: 'architecture',
    label: 'Architecture Boxes',
    description: 'Connected system boxes with animated SVG arrows',
    accentColor: '#38bdf8',
  },
  {
    id: 'flowchart',
    label: 'Flowchart',
    description: 'Sequential steps with active step highlight',
    accentColor: '#a78bfa',
  },
  {
    id: 'code-typing',
    label: 'Code Typing',
    description: 'Dark IDE card with animated character typing',
    accentColor: '#34d399',
  },
  {
    id: 'callout',
    label: 'Callout / Stat',
    description: 'High-contrast stat or key takeaway card',
    accentColor: '#f59e0b',
  },
]

export function getDefaultDiagramProps(
  template: DiagramTemplateId,
): Record<string, JsonValue> {
  switch (template) {
    case 'architecture':
      return JSON.parse(JSON.stringify(DEFAULT_ARCHITECTURE_PROPS)) as Record<
        string,
        JsonValue
      >
    case 'flowchart':
      return JSON.parse(JSON.stringify(DEFAULT_FLOWCHART_PROPS)) as Record<
        string,
        JsonValue
      >
    case 'code-typing':
      return JSON.parse(JSON.stringify(DEFAULT_CODE_TYPING_PROPS)) as Record<
        string,
        JsonValue
      >
    case 'callout':
    default:
      return JSON.parse(JSON.stringify(DEFAULT_CALLOUT_PROPS)) as Record<
        string,
        JsonValue
      >
  }
}

export interface DiagramTemplateRendererProps {
  template: DiagramTemplateId
  props: Record<string, unknown>
  durationInFrames?: number
}

export function DiagramTemplateRenderer({
  template,
  props,
  durationInFrames,
}: DiagramTemplateRendererProps) {
  switch (template) {
    case 'architecture':
      return createElement(ArchitectureBoxes, { rawProps: props })
    case 'flowchart':
      return createElement(Flowchart, { rawProps: props, durationInFrames })
    case 'code-typing':
      return createElement(CodeTyping, { rawProps: props, durationInFrames })
    case 'callout':
    default:
      return createElement(CalloutCard, { rawProps: props })
  }
}
