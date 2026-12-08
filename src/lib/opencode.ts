import { createOpencodeClient } from '@opencode-ai/sdk'
import { z } from 'zod'
import {
  type AudioTrackItem,
  type CutSegment,
  DiagramTemplateIdSchema,
  EntranceAnimationSchema,
  JsonValueSchema,
  OverlayLayoutSchema,
  type VisualOverlayItem,
  type WordTimestamp,
} from './schema'

const DEFAULT_OPENCODE_URL = 'http://127.0.0.1:4096'
const HEALTH_TIMEOUT_MS = 2000

export function getOpencodeBaseUrl(): string {
  return process.env.OPENCODE_URL?.trim() || DEFAULT_OPENCODE_URL
}

export const AiReviewRetakeSchema = z.object({
  startWordId: z.string().min(1),
  endWordId: z.string().min(1),
  reason: z.string().min(1),
})

export const AiReviewSpellingFixSchema = z.object({
  wordId: z.string().min(1),
  suggestedText: z.string().min(1),
})

export const AiReviewResponseSchema = z.object({
  retakes: z.array(AiReviewRetakeSchema).default([]),
  spellingFixes: z.array(AiReviewSpellingFixSchema).default([]),
})

export type AiReviewResponse = z.infer<typeof AiReviewResponseSchema>

export interface OpencodeHealthResult {
  ok: boolean
  baseUrl: string
  error?: string
}

export async function checkOpencodeHealth(): Promise<OpencodeHealthResult> {
  const baseUrl = getOpencodeBaseUrl()
  const client = createOpencodeClient({ baseUrl })

  try {
    const result = await client.config.get({
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    })

    if (result.error) {
      return {
        ok: false,
        baseUrl,
        error:
          typeof result.error === 'string'
            ? result.error
            : 'OpenCode server returned an error',
      }
    }

    return { ok: true, baseUrl }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to reach opencode serve'
    return { ok: false, baseUrl, error: message }
  }
}

function extractJsonFromText(raw: string): unknown {
  const trimmed = raw.trim()
  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()

  try {
    return JSON.parse(withoutFences)
  } catch {
    const firstBrace = withoutFences.indexOf('{')
    const lastBrace = withoutFences.lastIndexOf('}')
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const slice = withoutFences.slice(firstBrace, lastBrace + 1)
      return JSON.parse(slice)
    }
    throw new Error('OpenCode response did not contain valid JSON')
  }
}

function buildReviewPrompt(
  words: WordTimestamp[],
  glossaryText: string,
): string {
  const glossaryTerms = glossaryText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))

  const formattedWords = words
    .filter((w) => !w.deleted)
    .map(
      (w) =>
        `[${w.id}] (${w.startSec.toFixed(2)}s-${w.endSec.toFixed(2)}s) ${w.displayText}`,
    )
    .join('\n')

  return [
    'You are reviewing a word-level transcript from an Egyptian Arabic + English tech video.',
    'Analyze the transcript for two things:',
    '1. "retakes": Suspected false starts, repeated phrases, stumbles, or self-corrections where the speaker restarts a sentence. Specify exact "startWordId" and "endWordId" from the transcript and a short "reason".',
    '2. "spellingFixes": Egyptian Arabic dialect or English technical term spelling/transliteration mistakes (for example misheard English library/tool names or misspelled Arabic words). Reference the glossary terms below when applicable. Only include words that actually need changing, and preserve word boundaries (do not merge multiple words into one).',
    '',
    'Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary):',
    '{',
    '  "retakes": [',
    '    { "startWordId": "w_1", "endWordId": "w_4", "reason": "False start repeated in next line" }',
    '  ],',
    '  "spellingFixes": [',
    '    { "wordId": "w_12", "suggestedText": "TypeScript" }',
    '  ]',
    '}',
    '',
    glossaryTerms.length > 0
      ? `Glossary terms:\n${glossaryTerms.join(', ')}`
      : 'Glossary terms: (none provided)',
    '',
    'Timestamped words:',
    formattedWords,
  ].join('\n')
}

export async function runAiTranscriptReview(
  words: WordTimestamp[],
  glossaryText: string,
): Promise<AiReviewResponse> {
  const activeWords = words.filter((w) => !w.deleted)
  if (activeWords.length === 0) {
    return { retakes: [], spellingFixes: [] }
  }

  const baseUrl = getOpencodeBaseUrl()
  const client = createOpencodeClient({ baseUrl })

  const sessionResult = await client.session.create({
    body: { title: 'Transcript AI Review' },
  })

  if (sessionResult.error || !sessionResult.data?.id) {
    throw new Error(
      'Failed to create OpenCode session. Is `opencode serve` running?',
    )
  }

  const sessionId = sessionResult.data.id
  const prompt = buildReviewPrompt(activeWords, glossaryText)

  const promptResult = await client.session.prompt({
    path: { id: sessionId },
    body: {
      parts: [{ type: 'text', text: prompt }],
    },
  })

  if (promptResult.error || !promptResult.data) {
    throw new Error('OpenCode prompt failed while reviewing transcript')
  }

  const textParts = promptResult.data.parts
    .filter((part): part is Extract<typeof part, { type: 'text' }> => {
      return part.type === 'text'
    })
    .map((part) => part.text)
    .join('\n')
    .trim()

  if (!textParts) {
    throw new Error('OpenCode returned an empty response')
  }

  const parsedJson = extractJsonFromText(textParts)
  const validated = AiReviewResponseSchema.parse(parsedJson)

  const wordIndexById = new Map<string, number>()
  for (let i = 0; i < words.length; i++) {
    wordIndexById.set(words[i].id, i)
  }

  const validRetakes = validated.retakes.filter((retake) => {
    const startIdx = wordIndexById.get(retake.startWordId)
    const endIdx = wordIndexById.get(retake.endWordId)
    return (
      startIdx !== undefined &&
      endIdx !== undefined &&
      startIdx <= endIdx
    )
  })

  const validSpellingFixes = validated.spellingFixes.filter((fix) => {
    const idx = wordIndexById.get(fix.wordId)
    if (idx === undefined) return false
    const word = words[idx]
    return fix.suggestedText.trim().length > 0 && fix.suggestedText !== word.displayText
  })

  return {
    retakes: validRetakes,
    spellingFixes: validSpellingFixes,
  }
}

export const AiDirectorVisualOverlaySchema = z.object({
  kind: z.enum(['diagram', 'placeholder']),
  anchorWordId: z.string().min(1),
  anchorOffsetSec: z.number().optional(),
  durationSec: z.number().positive().default(3.5),
  layout: OverlayLayoutSchema.default('floating-card'),
  animation: EntranceAnimationSchema.default('pop'),
  sfxAssetId: z.string().optional(),
  reason: z.string().min(1),
  diagram: z
    .object({
      template: DiagramTemplateIdSchema,
      props: z.record(z.string(), JsonValueSchema).default({}),
    })
    .optional(),
  placeholder: z
    .object({
      prompt: z.string().min(1),
      suggestedKind: z.enum(['image', 'broll']),
    })
    .optional(),
})
export type AiDirectorVisualOverlayPatch = z.infer<
  typeof AiDirectorVisualOverlaySchema
>

export const AiDirectorCutPolishSchema = z.object({
  cutId: z.string().min(1),
  zoomPreset: z.enum(['1.1x', '1.15x']),
  cutSfxAssetId: z.string().optional(),
  reason: z.string().min(1),
})
export type AiDirectorCutPolishPatch = z.infer<
  typeof AiDirectorCutPolishSchema
>

export const AiDirectorSfxClipSchema = z.object({
  assetName: z.string().min(1),
  label: z.string().min(1),
  anchorWordId: z.string().min(1),
  anchorOffsetSec: z.number().optional(),
  durationSec: z.number().positive().default(1),
  reason: z.string().min(1),
})
export type AiDirectorSfxClipPatch = z.infer<typeof AiDirectorSfxClipSchema>

export const AiDirectorPatchSchema = z.object({
  visualOverlays: z.array(AiDirectorVisualOverlaySchema).default([]),
  cutPolish: z.array(AiDirectorCutPolishSchema).default([]),
  sfxClips: z.array(AiDirectorSfxClipSchema).default([]),
})
export type AiDirectorPatch = z.infer<typeof AiDirectorPatchSchema>

export type AiDirectorMode = 'auto-suggest' | 'prompt'
export type AiDirectorPatchStatus = 'pending' | 'accepted' | 'rejected'

export interface ProposedVisualOverlayPatch {
  id: string
  status: AiDirectorPatchStatus
  reason: string
  overlay: VisualOverlayItem
}

export interface ProposedCutPolishPatch {
  id: string
  status: AiDirectorPatchStatus
  cutId: string
  zoomPreset: '1.1x' | '1.15x'
  cutSfxAssetId?: string
  reason: string
  startSec?: number
  endSec?: number
}

export interface ProposedSfxClipPatch {
  id: string
  status: AiDirectorPatchStatus
  reason: string
  clip: AudioTrackItem
}

export interface ProposedAiDirectorPatch {
  mode: AiDirectorMode
  prompt?: string
  visualOverlays: ProposedVisualOverlayPatch[]
  cutPolish: ProposedCutPolishPatch[]
  sfxClips: ProposedSfxClipPatch[]
}

export interface RunAiDirectorPatchInput {
  words: WordTimestamp[]
  cuts: CutSegment[]
  sfxNames: string[]
  mode: AiDirectorMode
  prompt?: string
  glossaryText?: string
}

function buildDirectorPrompt({
  words,
  cuts,
  sfxNames,
  mode,
  prompt,
  glossaryText = '',
}: RunAiDirectorPatchInput): string {
  const glossaryTerms = glossaryText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))

  const formattedWords = words
    .filter((w) => !w.deleted)
    .map(
      (w) =>
        `[${w.id}] (${w.startSec.toFixed(2)}s-${w.endSec.toFixed(2)}s) ${w.displayText}`,
    )
    .join('\n')

  const formattedCuts = cuts
    .filter((c) => c.enabled && c.status !== 'rejected')
    .map(
      (c) =>
        `[${c.id}] ${c.start.toFixed(2)}s-${c.end.toFixed(2)}s (reason: ${c.reason})`,
    )
    .join('\n')

  const modeInstruction =
    mode === 'auto-suggest'
      ? [
          'MODE: Full-video editorial pass ("auto-suggest").',
          'Propose high-impact visual overlays (diagrams for technical explanations/flows/code/stats, and placeholder slots for visual B-roll/illustrations), sparse opt-in punch-in zooms ONLY on deliberate emphasis or topic-shift cuts (never spammy), and subtle SFX accents where appropriate.',
        ].join(' ')
      : [
          'MODE: Targeted user instruction ("prompt").',
          `Fulfill the user instruction below accurately using the transcript and cuts:`,
          `USER PROMPT: "${prompt?.trim() ?? ''}"`,
        ].join('\n')

  return [
    'You are an AI Video Director for a talking-head Egyptian Arabic + English tech video.',
    modeInstruction,
    '',
    'CRITICAL RULES:',
    '1. Placeholder-first for images/B-roll: Whenever you suggest an image or B-roll clip, you MUST set "kind": "placeholder" with "placeholder": { "prompt": "<detailed visual description>", "suggestedKind": "image" | "broll" }. Never invent image URLs or file paths.',
    '2. Diagrams: Set "kind": "diagram" with "diagram": { "template": <templateId>, "props": { ... } } using one of these 4 exact templates:',
    '   - "architecture": { "title": string, "nodes": [{ "id": string, "label": string, "sublabel"?: string, "color"?: string }], "connections": [{ "from": string, "to": string, "label"?: string }] }',
    '   - "flowchart": { "title": string, "direction": "vertical" | "horizontal", "steps": [{ "label": string, "detail"?: string }] }',
    '   - "code-typing": { "title"?: string, "language"?: string, "code": string }',
    '   - "callout": { "stat": string, "label": string, "subtext"?: string, "accentColor"?: string }',
    '   Note: Diagram text supports Arabic, English, or mixed BiDi text.',
    '3. Layouts & animations: "layout" must be "full-screen" | "top-half-split" | "floating-card". "animation" must be "none" | "pop" | "slide" | "fade".',
    '4. Anchoring: Every "anchorWordId" MUST be an exact word ID from the transcript below.',
    '5. Opt-in Cut Polish: Only reference exact "cutId" values from the Cuts list below. Only suggest "zoomPreset" ("1.1x" or "1.15x") on deliberate emphasis or topic-shift cuts—keep it sparse.',
    '6. SFX: Any "sfxAssetId", "cutSfxAssetId", or "sfxClips[].assetName" MUST be an exact filename from the Available SFX list below. If the list is empty or none fit, omit those fields and return an empty "sfxClips" array.',
    '7. Return ONLY valid JSON matching the exact schema below (no markdown fences, no commentary).',
    '',
    'JSON SCHEMA:',
    '{',
    '  "visualOverlays": [',
    '    {',
    '      "kind": "diagram",',
    '      "anchorWordId": "w_10",',
    '      "anchorOffsetSec": 0,',
    '      "durationSec": 4,',
    '      "layout": "floating-card",',
    '      "animation": "pop",',
    '      "sfxAssetId": "pop.wav",',
    '      "reason": "Visualizes the Docker + FastAPI backend architecture mentioned here",',
    '      "diagram": { "template": "architecture", "props": { "title": "...", "nodes": [], "connections": [] } }',
    '    },',
    '    {',
    '      "kind": "placeholder",',
    '      "anchorWordId": "w_25",',
    '      "durationSec": 3,',
    '      "layout": "top-half-split",',
    '      "animation": "slide",',
    '      "reason": "B-roll slot illustrating local GPU inference",',
    '      "placeholder": { "prompt": "Close-up of terminal running local LLM inference", "suggestedKind": "broll" }',
    '    }',
    '  ],',
    '  "cutPolish": [',
    '    { "cutId": "cut-1", "zoomPreset": "1.1x", "cutSfxAssetId": "whoosh.wav", "reason": "Topic shift punch-in" }',
    '  ],',
    '  "sfxClips": [',
    '    { "assetName": "whoosh.wav", "label": "Topic transition", "anchorWordId": "w_40", "anchorOffsetSec": 0, "durationSec": 0.8, "reason": "Accents section transition" }',
    '  ]',
    '}',
    '',
    glossaryTerms.length > 0
      ? `Glossary terms:\n${glossaryTerms.join(', ')}`
      : 'Glossary terms: (none provided)',
    '',
    sfxNames.length > 0
      ? `Available SFX filenames (assets/sfx/):\n${sfxNames.join(', ')}`
      : 'Available SFX filenames (assets/sfx/): (none available — do not suggest any SFX filenames)',
    '',
    formattedCuts.length > 0
      ? `Cuts:\n${formattedCuts}`
      : 'Cuts: (none)',
    '',
    'Timestamped words:',
    formattedWords,
  ].join('\n')
}

export async function runAiDirectorPatch(
  input: RunAiDirectorPatchInput,
): Promise<AiDirectorPatch> {
  if (input.mode === 'prompt' && !input.prompt?.trim()) {
    throw new Error('Prompt text is required when mode is "prompt"')
  }

  const activeWords = input.words.filter((w) => !w.deleted)
  if (activeWords.length === 0) {
    return { visualOverlays: [], cutPolish: [], sfxClips: [] }
  }

  const baseUrl = getOpencodeBaseUrl()
  const client = createOpencodeClient({ baseUrl })

  const sessionResult = await client.session.create({
    body: {
      title:
        input.mode === 'auto-suggest'
          ? 'AI Director Auto-Suggest'
          : 'AI Director Prompt',
    },
  })

  if (sessionResult.error || !sessionResult.data?.id) {
    throw new Error(
      'Failed to create OpenCode session. Is `opencode serve` running?',
    )
  }

  const sessionId = sessionResult.data.id
  const promptText = buildDirectorPrompt({
    ...input,
    words: activeWords,
  })

  const promptResult = await client.session.prompt({
    path: { id: sessionId },
    body: {
      parts: [{ type: 'text', text: promptText }],
    },
  })

  if (promptResult.error || !promptResult.data) {
    throw new Error('OpenCode prompt failed while generating AI Director patch')
  }

  const textParts = promptResult.data.parts
    .filter((part): part is Extract<typeof part, { type: 'text' }> => {
      return part.type === 'text'
    })
    .map((part) => part.text)
    .join('\n')
    .trim()

  if (!textParts) {
    throw new Error('OpenCode returned an empty response')
  }

  const parsedJson = extractJsonFromText(textParts)
  const validated = AiDirectorPatchSchema.parse(parsedJson)

  const wordIds = new Set(activeWords.map((w) => w.id))
  const cutIds = new Set(input.cuts.map((c) => c.id))
  const sfxSet = new Set(input.sfxNames)

  const visualOverlays = validated.visualOverlays
    .filter((overlay) => {
      if (!wordIds.has(overlay.anchorWordId)) return false
      if (overlay.kind === 'diagram' && !overlay.diagram) return false
      if (overlay.kind === 'placeholder' && !overlay.placeholder) return false
      return true
    })
    .map((overlay) => {
      const sfxAssetId =
        overlay.sfxAssetId && sfxSet.has(overlay.sfxAssetId)
          ? overlay.sfxAssetId
          : undefined
      return {
        ...overlay,
        sfxAssetId,
        diagram: overlay.kind === 'diagram' ? overlay.diagram : undefined,
        placeholder:
          overlay.kind === 'placeholder' ? overlay.placeholder : undefined,
      }
    })

  const cutPolish = validated.cutPolish
    .filter((polish) => cutIds.has(polish.cutId))
    .map((polish) => ({
      ...polish,
      cutSfxAssetId:
        polish.cutSfxAssetId && sfxSet.has(polish.cutSfxAssetId)
          ? polish.cutSfxAssetId
          : undefined,
    }))

  const sfxClips = validated.sfxClips.filter(
    (clip) => wordIds.has(clip.anchorWordId) && sfxSet.has(clip.assetName),
  )

  return {
    visualOverlays,
    cutPolish,
    sfxClips,
  }
}
