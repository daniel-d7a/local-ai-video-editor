import { z } from 'zod'

export const AspectRatioSchema = z.enum(['9:16', '16:9', '1:1'])
export type AspectRatio = z.infer<typeof AspectRatioSchema>

export const ASPECT_RATIO_DIMENSIONS: Record<
  AspectRatio,
  { width: number; height: number; label: string }
> = {
  '9:16': { width: 1080, height: 1920, label: 'Portrait (9:16)' },
  '16:9': { width: 1920, height: 1080, label: 'Landscape (16:9)' },
  '1:1': { width: 1080, height: 1080, label: 'Square (1:1)' },
}

export const SourceVideoSchema = z.object({
  path: z.string().min(1),
  durationSec: z.number().nonnegative().default(0),
  width: z.number().int().nonnegative().default(0),
  height: z.number().int().nonnegative().default(0),
  cropOffsetX: z.number().min(-1).max(1).default(0),
})
export type SourceVideo = z.infer<typeof SourceVideoSchema>

export const WhisperConfigSchema = z.object({
  model: z.enum(['large-v3-turbo', 'large-v3']).default('large-v3-turbo'),
  computeType: z.enum(['int8_float16', 'int8']).default('int8_float16'),
})
export type WhisperConfig = z.infer<typeof WhisperConfigSchema>

export const SilenceSettingsSchema = z.object({
  minSilenceSec: z.number().min(0.05).max(10).default(0.4),
  padBeforeSec: z.number().min(0).max(2).default(0.08),
  padAfterSec: z.number().min(0).max(2).default(0.08),
})
export type SilenceSettings = z.infer<typeof SilenceSettingsSchema>

export const WordAiFixSchema = z.object({
  suggestedText: z.string(),
  status: z.enum(['pending', 'accepted', 'rejected']).default('pending'),
})
export type WordAiFix = z.infer<typeof WordAiFixSchema>

export const WordTimestampSchema = z.object({
  id: z.string(),
  sourceId: z.string().optional(),
  rawText: z.string(),
  displayText: z.string(),
  startSec: z.number().nonnegative(),
  endSec: z.number().nonnegative(),
  probability: z.number().min(0).max(1).optional(),
  deleted: z.boolean().default(false),
  aiFix: WordAiFixSchema.optional(),
})
export type WordTimestamp = z.infer<typeof WordTimestampSchema>

export const TimeIntervalSchema = z.object({
  startSec: z.number().nonnegative(),
  endSec: z.number().nonnegative(),
})
export type TimeInterval = z.infer<typeof TimeIntervalSchema>

export const RawWordItemSchema = z.object({
  id: z.string(),
  rawText: z.string(),
  startSec: z.number().nonnegative(),
  endSec: z.number().nonnegative(),
  probability: z.number().min(0).max(1).optional(),
})
export type RawWordItem = z.infer<typeof RawWordItemSchema>

export const RawAnalysisSchema = z.object({
  version: z.string().default('1.0'),
  model: z.string(),
  computeType: z.string(),
  durationSec: z.number().nonnegative(),
  speechIntervals: z.array(TimeIntervalSchema).default([]),
  silenceIntervals: z.array(TimeIntervalSchema).default([]),
  words: z.array(RawWordItemSchema).default([]),
})
export type RawAnalysis = z.infer<typeof RawAnalysisSchema>

export const AnalyzeRequestSchema = z.object({
  model: z.enum(['large-v3-turbo', 'large-v3']).optional(),
  computeType: z.enum(['int8_float16', 'int8']).optional(),
  sourceId: z.string().optional(),
  analyzeAll: z.boolean().optional(),
})
export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>

export const OverlayLayoutSchema = z.enum([
  'full-screen',
  'top-half-split',
  'floating-card',
])
export type OverlayLayout = z.infer<typeof OverlayLayoutSchema>

export const EntranceAnimationSchema = z.enum([
  'none',
  'pop',
  'slide',
  'fade',
])
export type EntranceAnimation = z.infer<typeof EntranceAnimationSchema>

export const CutZoomPresetSchema = z.enum(['none', '1.1x', '1.15x'])
export type CutZoomPreset = z.infer<typeof CutZoomPresetSchema>

export const DiagramTemplateIdSchema = z.enum([
  'architecture',
  'flowchart',
  'code-typing',
  'callout',
])
export type DiagramTemplateId = z.infer<typeof DiagramTemplateIdSchema>

export const MediaSourceKindSchema = z.enum(['video', 'image', 'audio'])
export type MediaSourceKind = z.infer<typeof MediaSourceKindSchema>

export const MediaSourceSchema = z.object({
  id: z.string(),
  label: z.string(),
  path: z.string(),
  kind: MediaSourceKindSchema,
  durationSec: z.number().nonnegative().default(0),
  width: z.number().int().nonnegative().default(0),
  height: z.number().int().nonnegative().default(0),
  cropOffsetX: z.number().min(-1).max(1).default(0),
})
export type MediaSource = z.infer<typeof MediaSourceSchema>

export const VideoClipLayoutSchema = z.enum([
  'full-screen',
  'top-half-split',
  'floating-card',
  'pip',
])
export type VideoClipLayout = z.infer<typeof VideoClipLayoutSchema>

export const VideoClipSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  track: z.enum(['video1', 'video2']).default('video1'),
  sourceStartSec: z.number().nonnegative().default(0),
  sourceEndSec: z.number().nonnegative(),
  orderIndex: z.number().int().nonnegative().optional(),
  timelineStartSec: z.number().nonnegative().optional(),
  anchorWordId: z.string().optional(),
  anchorOffsetSec: z.number().optional(),
  layout: VideoClipLayoutSchema.optional(),
  muteAudio: z.boolean().default(false),
  zoomPreset: CutZoomPresetSchema.default('none'),
  cutSfxAssetId: z.string().optional(),
})
export type VideoClip = z.infer<typeof VideoClipSchema>

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ]),
)

export const VisualOverlayItemSchema = z.object({
  id: z.string(),
  kind: z.enum(['diagram', 'image', 'placeholder']),
  anchorWordId: z.string().optional(),
  anchorOffsetSec: z.number().optional(),
  timelineStartSec: z.number().nonnegative().default(0),
  durationSec: z.number().positive().default(3),
  layout: OverlayLayoutSchema.default('full-screen'),
  positionY: z.number().min(0).max(1).optional(),
  scale: z.number().positive().optional(),
  animation: EntranceAnimationSchema.default('pop'),
  sfxAssetId: z.string().optional(),
  diagram: z
    .object({
      template: DiagramTemplateIdSchema,
      props: z.record(z.string(), JsonValueSchema).default({}),
    })
    .optional(),
  mediaSourceId: z.string().optional(),
  placeholder: z
    .object({
      prompt: z.string(),
      suggestedKind: z.enum(['image', 'broll']),
    })
    .optional(),
  aiReview: z
    .object({
      status: z.enum(['pending', 'accepted', 'rejected']).default('pending'),
      reason: z.string().optional(),
    })
    .optional(),
})
export type VisualOverlayItem = z.infer<typeof VisualOverlayItemSchema>

export const AudioTrackItemSchema = z.object({
  id: z.string(),
  assetPath: z.string(),
  label: z.string(),
  anchorWordId: z.string().optional(),
  anchorOffsetSec: z.number().optional(),
  timelineStartSec: z.number().nonnegative().default(0),
  durationSec: z.number().nonnegative().default(0),
  volume: z.number().min(0).max(2).default(0.8),
  fadeInSec: z.number().nonnegative().default(0),
  fadeOutSec: z.number().nonnegative().default(0),
  autoDuck: z.boolean().default(false),
  muted: z.boolean().default(false),
})
export type AudioTrackItem = z.infer<typeof AudioTrackItemSchema>

export const CutSegmentSchema = z.object({
  id: z.string(),
  sourceId: z.string().optional(),
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  reason: z.enum(['silence', 'retake', 'manual', 'transcript']).default('manual'),
  status: z.enum(['active', 'pending', 'rejected']).default('active'),
  enabled: z.boolean().default(true),
  note: z.string().optional(),
  zoomPreset: CutZoomPresetSchema.default('none'),
  cutSfxAssetId: z.string().optional(),
})
export type CutSegment = z.infer<typeof CutSegmentSchema>

export const CaptionSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  wordsPerChunk: z.number().int().min(2).max(5).default(4),
  preset: z
    .enum(['bold-outline', 'highlight-pill', 'minimal'])
    .default('bold-outline'),
  fontFamily: z
    .enum(['IBM Plex Sans Arabic', 'Cairo'])
    .default('IBM Plex Sans Arabic'),
  showSafeZone: z.boolean().default(false),
  style: z.enum(['karaoke', 'clean', 'bold']).default('karaoke'),
  fontSize: z.number().int().positive().default(56),
  positionY: z.number().min(0).max(1).default(0.78),
  highlightColor: z.string().default('#facc15'),
  textColor: z.string().default('#ffffff'),
})
export type CaptionSettings = z.infer<typeof CaptionSettingsSchema>

export const TrackItemSchema = z.object({
  id: z.string(),
  type: z.enum(['broll', 'overlay', 'audio']).default('overlay'),
  src: z.string().optional(),
  startSec: z.number().nonnegative(),
  durationSec: z.number().positive(),
  label: z.string().optional(),
})
export type TrackItem = z.infer<typeof TrackItemSchema>

export const ProjectSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  aspectRatio: AspectRatioSchema.default('9:16'),
  fps: z.number().int().positive().default(30),
  sourceVideo: SourceVideoSchema,
  whisper: WhisperConfigSchema.default({
    model: 'large-v3-turbo',
    computeType: 'int8_float16',
  }),
  silenceSettings: SilenceSettingsSchema.default({
    minSilenceSec: 0.4,
    padBeforeSec: 0.08,
    padAfterSec: 0.08,
  }),
  words: z.array(WordTimestampSchema).default([]),
  cuts: z.array(CutSegmentSchema).default([]),
  captions: CaptionSettingsSchema.default({
    enabled: true,
    style: 'karaoke',
    fontSize: 56,
    positionY: 0.78,
    highlightColor: '#facc15',
    textColor: '#ffffff',
  }),
  tracks: z.array(TrackItemSchema).default([]),
  sources: z.array(MediaSourceSchema).default([]),
  videoClips: z.array(VideoClipSchema).default([]),
  visualOverlays: z.array(VisualOverlayItemSchema).default([]),
  audioClips: z.array(AudioTrackItemSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type Project = z.infer<typeof ProjectSchema>

export const CreateProjectInputSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required').max(120),
  aspectRatio: AspectRatioSchema.default('9:16'),
  videoPath: z.string().trim().min(1, 'Local video path is required'),
})
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>

export const UpdateProjectInputSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  aspectRatio: AspectRatioSchema.optional(),
  sourceVideo: SourceVideoSchema.partial().optional(),
  whisper: WhisperConfigSchema.partial().optional(),
  silenceSettings: SilenceSettingsSchema.partial().optional(),
  words: z.array(WordTimestampSchema).optional(),
  cuts: z.array(CutSegmentSchema).optional(),
  captions: CaptionSettingsSchema.partial().optional(),
  tracks: z.array(TrackItemSchema).optional(),
  sources: z.array(MediaSourceSchema).optional(),
  videoClips: z.array(VideoClipSchema).optional(),
  visualOverlays: z.array(VisualOverlayItemSchema).optional(),
  audioClips: z.array(AudioTrackItemSchema).optional(),
})
export type UpdateProjectInput = z.infer<typeof UpdateProjectInputSchema>
