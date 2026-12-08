import {
  AbsoluteFill,
  Audio,
  Html5Video,
  Sequence,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion'
import { CaptionOverlay } from '~/components/CaptionOverlay'
import { VisualOverlayRenderer } from '~/components/VisualOverlayRenderer'
import { resolveAnchoredTime } from '~/lib/anchoring'
import {
  findCutAtSourceTime,
  timelineToSourceSec,
  type PreviewMode,
  type TimelineSegment,
} from '~/lib/cuts'
import type {
  AudioTrackItem,
  CaptionSettings,
  CutSegment,
  CutZoomPreset,
  MediaSource,
  VideoClip,
  VideoClipLayout,
  VisualOverlayItem,
  WordTimestamp,
} from '~/lib/schema'

export interface VideoCompositionProps {
  videoSrc: string
  cropOffsetX: number
  previewMode?: PreviewMode
  segments?: TimelineSegment[]
  activeCuts?: CutSegment[]
  words?: WordTimestamp[]
  cuts?: CutSegment[]
  captions?: CaptionSettings
  video2Clips?: VideoClip[]
  visualOverlays?: VisualOverlayItem[]
  audioClips?: AudioTrackItem[]
  sources?: MediaSource[]
  projectId?: string
  sfxBaseUrl?: string
  isExport?: boolean
}

function getCutBadgeStyle(reason: CutSegment['reason']): {
  label: string
  bg: string
  border: string
  color: string
} {
  switch (reason) {
    case 'silence':
      return {
        label: 'SILENCE',
        bg: 'rgba(245, 158, 11, 0.22)',
        border: 'rgba(251, 191, 36, 0.7)',
        color: '#fde68a',
      }
    case 'retake':
      return {
        label: 'RETAKE',
        bg: 'rgba(244, 63, 94, 0.24)',
        border: 'rgba(251, 113, 133, 0.7)',
        color: '#fecdd3',
      }
    case 'transcript':
      return {
        label: 'TRANSCRIPT CUT',
        bg: 'rgba(113, 113, 122, 0.3)',
        border: 'rgba(161, 161, 170, 0.7)',
        color: '#e4e4e7',
      }
    case 'manual':
    default:
      return {
        label: 'MANUAL CUT',
        bg: 'rgba(113, 113, 122, 0.3)',
        border: 'rgba(161, 161, 170, 0.7)',
        color: '#e4e4e7',
      }
  }
}

function getZoomScale(zoomPreset?: CutZoomPreset): number {
  switch (zoomPreset) {
    case '1.1x':
      return 1.1
    case '1.15x':
      return 1.15
    case 'none':
    default:
      return 1
  }
}

function buildVideoStyle(
  offsetX: number,
  zoomPreset?: CutZoomPreset,
): React.CSSProperties {
  const clampedOffset = Math.max(-1, Math.min(1, offsetX))
  const objectPositionX = 50 + clampedOffset * 50
  const scale = getZoomScale(zoomPreset)
  return {
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    objectPosition: `${objectPositionX}% 50%`,
    transform: `scale(${scale})`,
    transformOrigin: 'center center',
  }
}

function getVideo2ContainerStyle(
  layout: VideoClipLayout | undefined,
  source?: MediaSource,
): React.CSSProperties {
  switch (layout) {
    case 'pip': {
      const aspectRatio =
        source && source.width > 0 && source.height > 0 && source.width > source.height
          ? '16 / 9'
          : '9 / 16'
      return {
        position: 'absolute',
        top: 32,
        right: 32,
        width: '34%',
        aspectRatio,
        borderRadius: 18,
        overflow: 'hidden',
        border: '2px solid rgba(255, 255, 255, 0.24)',
        boxShadow: '0 16px 40px rgba(0, 0, 0, 0.55)',
        backgroundColor: '#000',
      }
    }
    case 'top-half-split':
      return {
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '50%',
        overflow: 'hidden',
        borderBottom: '2px solid rgba(255, 255, 255, 0.18)',
        backgroundColor: '#000',
      }
    case 'floating-card':
      return {
        position: 'absolute',
        top: 48,
        left: '10%',
        width: '80%',
        height: '42%',
        borderRadius: 18,
        overflow: 'hidden',
        border: '2px solid rgba(255, 255, 255, 0.2)',
        boxShadow: '0 18px 44px rgba(0, 0, 0, 0.5)',
        backgroundColor: '#000',
      }
    case 'full-screen':
    default:
      return {
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        overflow: 'hidden',
      }
  }
}

function resolveVideo2Src(
  clip: VideoClip,
  sources: MediaSource[],
  projectId?: string,
): string {
  if (projectId) {
    return `/api/projects/${projectId}/media/${clip.sourceId}`
  }
  const source = sources.find((s) => s.id === clip.sourceId)
  return source?.path ?? ''
}

export function VideoComposition({
  videoSrc,
  cropOffsetX,
  previewMode = 'full',
  segments = [],
  activeCuts = [],
  words = [],
  cuts = [],
  captions,
  video2Clips = [],
  visualOverlays = [],
  audioClips = [],
  sources = [],
  projectId,
  sfxBaseUrl = '/api/sfx',
  isExport = false,
}: VideoCompositionProps) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  const defaultVideoStyle = buildVideoStyle(cropOffsetX)

  const renderVideo2Sequences = (timelineSegments: TimelineSegment[]) => {
    const v2Clips = video2Clips.filter((c) => c.track === 'video2')
    if (v2Clips.length === 0) return null

    const timelineTotalSec =
      timelineSegments.length > 0
        ? timelineSegments[timelineSegments.length - 1].timelineEndSec
        : 0

    return v2Clips.map((clip) => {
      const clipDurationSec = Math.max(
        0.1,
        clip.sourceEndSec - clip.sourceStartSec,
      )
      const safeTotalSec =
        timelineTotalSec > 0
          ? timelineTotalSec
          : (clip.timelineStartSec ?? 0) + clipDurationSec

      const resolved = resolveAnchoredTime(
        {
          anchorWordId: clip.anchorWordId,
          anchorOffsetSec: clip.anchorOffsetSec,
          timelineStartSec: clip.timelineStartSec ?? 0,
          durationSec: clipDurationSec,
        },
        words,
        timelineSegments,
        safeTotalSec,
      )

      const resolvedDurSec = resolved.endSec - resolved.startSec
      if (resolvedDurSec <= 0.02) return null

      const clipSrc = resolveVideo2Src(clip, sources, projectId)
      if (!clipSrc) return null

      const fromFrame = Math.max(0, Math.round(resolved.startSec * fps))
      const durationInFrames = Math.max(1, Math.round(resolvedDurSec * fps))
      const trimBefore = Math.max(0, Math.round(clip.sourceStartSec * fps))
      const trimAfter = Math.max(
        trimBefore + 1,
        Math.round((clip.sourceStartSec + resolvedDurSec) * fps),
      )
      const source = sources.find((s) => s.id === clip.sourceId)
      const containerStyle = getVideo2ContainerStyle(clip.layout, source)

      return (
        <Sequence
          key={`v2-${clip.id}`}
          from={fromFrame}
          durationInFrames={durationInFrames}
        >
          <div style={containerStyle}>
            <Html5Video
              src={clipSrc}
              trimBefore={trimBefore}
              trimAfter={trimAfter}
              volume={clip.muteAudio ? 0 : 1}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              }}
            />
          </div>
        </Sequence>
      )
    })
  }

  const renderAudioTrackSequences = (timelineSegments: TimelineSegment[]) => {
    if (!audioClips || audioClips.length === 0) return null

    const timelineTotalSec =
      timelineSegments.length > 0
        ? timelineSegments[timelineSegments.length - 1].timelineEndSec
        : 0

    return audioClips.map((clip) => {
      if (clip.muted) return null

      const clipDurationSec = clip.durationSec > 0 ? clip.durationSec : 1.5
      const safeTotalSec =
        timelineTotalSec > 0
          ? timelineTotalSec
          : clip.timelineStartSec + clipDurationSec

      const resolved = resolveAnchoredTime(
        {
          anchorWordId: clip.anchorWordId,
          anchorOffsetSec: clip.anchorOffsetSec,
          timelineStartSec: clip.timelineStartSec,
          durationSec: clipDurationSec,
        },
        words,
        timelineSegments,
        safeTotalSec,
      )

      const resolvedDurSec = resolved.endSec - resolved.startSec
      if (resolvedDurSec <= 0.02) return null

      const audioSrc =
        clip.assetPath.startsWith('/') ||
        clip.assetPath.startsWith('http://') ||
        clip.assetPath.startsWith('https://')
          ? clip.assetPath
          : `${sfxBaseUrl}/${encodeURIComponent(clip.assetPath)}`

      const fromFrame = Math.max(0, Math.round(resolved.startSec * fps))
      const durationInFrames = Math.max(1, Math.round(resolvedDurSec * fps))
      const baseVolume = Math.max(0, Math.min(2, clip.volume ?? 0.8))
      const fadeInFrames =
        clip.fadeInSec > 0 ? Math.max(1, clip.fadeInSec * fps) : 0
      const fadeOutFrames =
        clip.fadeOutSec > 0 ? Math.max(1, clip.fadeOutSec * fps) : 0

      return (
        <Sequence
          key={`aud-${clip.id}`}
          from={fromFrame}
          durationInFrames={durationInFrames}
        >
          <Audio
            src={audioSrc}
            volume={(localFrame) => {
              const fadeIn =
                fadeInFrames > 0
                  ? Math.min(1, (localFrame + 0.5) / fadeInFrames)
                  : 1
              const fadeOut =
                fadeOutFrames > 0
                  ? Math.min(
                      1,
                      (durationInFrames - localFrame - 0.5) / fadeOutFrames,
                    )
                  : 1
              const fadeGain = Math.max(0, Math.min(1, fadeIn, fadeOut))

              let duckGain = 1
              if (clip.autoDuck && words.length > 0) {
                const timelineSec = (fromFrame + localFrame) / fps
                const seg = timelineSegments.find(
                  (s) =>
                    timelineSec >= s.timelineStartSec &&
                    timelineSec <= s.timelineEndSec,
                )
                const currentSourceTime = seg
                  ? seg.sourceStartSec + (timelineSec - seg.timelineStartSec)
                  : timelineToSourceSec(timelineSec, timelineSegments)
                const segSourceId = seg?.sourceId

                const isSpeechActive = words.some((w) => {
                  if (w.deleted) return false
                  if (segSourceId && w.sourceId && w.sourceId !== segSourceId) {
                    return false
                  }
                  return (
                    currentSourceTime >= w.startSec - 0.04 &&
                    currentSourceTime <= w.endSec + 0.04
                  )
                })
                if (isSpeechActive) {
                  duckGain = 0.3
                }
              }

              return Math.max(0, baseVolume * fadeGain * duckGain)
            }}
          />
        </Sequence>
      )
    })
  }

  if (previewMode === 'edited') {
    if (segments.length === 0) {
      return (
        <AbsoluteFill
          style={{
            backgroundColor: '#09090b',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#a1a1aa',
            fontSize: 24,
            fontFamily: 'sans-serif',
          }}
        >
          All segments cut
        </AbsoluteFill>
      )
    }

    const fadeFrames = Math.max(1, Math.round(0.02 * fps))

    return (
      <AbsoluteFill style={{ backgroundColor: '#09090b' }}>
        {segments.map((seg) => {
          const fromFrame = Math.max(0, Math.round(seg.timelineStartSec * fps))
          const endFrame = Math.max(
            fromFrame + 1,
            Math.round(seg.timelineEndSec * fps),
          )
          const durationInFrames = Math.max(1, endFrame - fromFrame)
          const trimBefore = Math.max(0, Math.round(seg.sourceStartSec * fps))
          const trimAfter = Math.max(
            trimBefore + 1,
            Math.round(seg.sourceEndSec * fps),
          )
          const segSrc = seg.videoSrc ?? videoSrc
          const segStyle = buildVideoStyle(
            seg.cropOffsetX !== undefined ? seg.cropOffsetX : cropOffsetX,
            seg.zoomPreset,
          )

          return (
            <Sequence
              key={seg.id}
              from={fromFrame}
              durationInFrames={durationInFrames}
            >
              <AbsoluteFill style={{ overflow: 'hidden' }}>
                <Html5Video
                  src={segSrc}
                  trimBefore={trimBefore}
                  trimAfter={trimAfter}
                  volume={(localFrame) => {
                    const fadeIn = (localFrame + 0.5) / fadeFrames
                    const fadeOut =
                      (durationInFrames - localFrame - 0.5) / fadeFrames
                    return Math.max(0, Math.min(1, fadeIn, fadeOut))
                  }}
                  style={segStyle}
                />
              </AbsoluteFill>
              {seg.cutSfxAssetId && seg.cutSfxAssetId !== 'none' && (
                <Sequence
                  from={0}
                  durationInFrames={Math.min(durationInFrames, fps * 2)}
                >
                  <Audio
                    src={`${sfxBaseUrl}/${encodeURIComponent(seg.cutSfxAssetId)}`}
                  />
                </Sequence>
              )}
            </Sequence>
          )
        })}
        {renderVideo2Sequences(segments)}
        {renderAudioTrackSequences(segments)}
        {projectId && visualOverlays.length > 0 && (
          <VisualOverlayRenderer
            visualOverlays={visualOverlays}
            words={words}
            editedSegments={segments}
            totalDurationSec={
              segments.length > 0
                ? segments[segments.length - 1].timelineEndSec
                : 0
            }
            sources={sources}
            projectId={projectId}
            isExport={isExport}
          />
        )}
        {captions?.enabled && words.length > 0 && (
          <CaptionOverlay
            words={words}
            cuts={cuts}
            captions={captions}
            segments={segments}
          />
        )}
      </AbsoluteFill>
    )
  }

  // Full Source Preview mode: play full video + highlight deletable regions
  const currentSourceSec = frame / fps
  const currentCut = findCutAtSourceTime(currentSourceSec, activeCuts)
  const badge = currentCut ? getCutBadgeStyle(currentCut.reason) : null

  return (
    <AbsoluteFill style={{ backgroundColor: '#09090b' }}>
      {segments.length > 0 ? (
        segments.map((seg) => {
          const fromFrame = Math.max(0, Math.round(seg.timelineStartSec * fps))
          const endFrame = Math.max(
            fromFrame + 1,
            Math.round(seg.timelineEndSec * fps),
          )
          const durationInFrames = Math.max(1, endFrame - fromFrame)
          const trimBefore = Math.max(0, Math.round(seg.sourceStartSec * fps))
          const trimAfter = Math.max(
            trimBefore + 1,
            Math.round(seg.sourceEndSec * fps),
          )
          const segSrc = seg.videoSrc ?? videoSrc
          const segStyle = buildVideoStyle(
            seg.cropOffsetX !== undefined ? seg.cropOffsetX : cropOffsetX,
            seg.zoomPreset,
          )

          return (
            <Sequence
              key={seg.id}
              from={fromFrame}
              durationInFrames={durationInFrames}
            >
              <AbsoluteFill style={{ overflow: 'hidden' }}>
                <Html5Video
                  src={segSrc}
                  trimBefore={trimBefore}
                  trimAfter={trimAfter}
                  style={segStyle}
                />
              </AbsoluteFill>
            </Sequence>
          )
        })
      ) : (
        <Html5Video src={videoSrc} style={defaultVideoStyle} />
      )}

      {renderVideo2Sequences(segments)}
      {renderAudioTrackSequences(segments)}
      {projectId && visualOverlays.length > 0 && (
        <VisualOverlayRenderer
          visualOverlays={visualOverlays}
          words={words}
          editedSegments={segments}
          totalDurationSec={
            segments.length > 0
              ? segments[segments.length - 1].timelineEndSec
              : 0
          }
          sources={sources}
          projectId={projectId}
          isExport={isExport}
        />
      )}

      {badge && (
        <>
          <AbsoluteFill
            style={{
              pointerEvents: 'none',
              border: `4px solid ${badge.border}`,
              backgroundColor: 'rgba(9, 9, 11, 0.22)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              top: 24,
              right: 24,
              padding: '8px 14px',
              borderRadius: 9999,
              backgroundColor: badge.bg,
              border: `1.5px solid ${badge.border}`,
              color: badge.color,
              fontSize: 18,
              fontWeight: 700,
              letterSpacing: '0.08em',
              fontFamily: 'sans-serif',
              backdropFilter: 'blur(6px)',
            }}
          >
            {badge.label}
          </div>
        </>
      )}
      {captions?.enabled && words.length > 0 && (
        <CaptionOverlay
          words={words}
          cuts={cuts}
          captions={captions}
          segments={segments.length > 0 ? segments : undefined}
        />
      )}
    </AbsoluteFill>
  )
}
