import type React from 'react'
import { AbsoluteFill, Composition, type CalculateMetadataFunction } from 'remotion'
import { CaptionOverlay } from '~/components/CaptionOverlay'
import {
  VideoComposition,
  type VideoCompositionProps,
} from '~/components/VideoComposition'
import { VisualOverlayRenderer } from '~/components/VisualOverlayRenderer'
import { ASPECT_RATIO_DIMENSIONS, type AspectRatio } from '~/lib/schema'

export type ExportCompositionProps = VideoCompositionProps & {
  aspectRatio?: AspectRatio
  fps?: number
  durationInFrames?: number
  mediaBaseUrl?: string
  [key: string]: unknown
}

const defaultProps: ExportCompositionProps = {
  videoSrc: '',
  cropOffsetX: 0,
  previewMode: 'edited',
  segments: [],
  activeCuts: [],
  words: [],
  cuts: [],
  aspectRatio: '9:16',
  fps: 30,
  durationInFrames: 30,
}

const calculateMetadata: CalculateMetadataFunction<ExportCompositionProps> = ({
  props,
}) => {
  const aspectRatio = props.aspectRatio ?? '9:16'
  const dims =
    ASPECT_RATIO_DIMENSIONS[aspectRatio] ?? ASPECT_RATIO_DIMENSIONS['9:16']
  const fps =
    typeof props.fps === 'number' && props.fps > 0 ? Math.round(props.fps) : 30
  const durationInFrames =
    typeof props.durationInFrames === 'number' && props.durationInFrames > 0
      ? Math.round(props.durationInFrames)
      : 30

  return {
    width: dims.width,
    height: dims.height,
    fps,
    durationInFrames,
  }
}

function OverlayComposition({
  words = [],
  cuts = [],
  captions,
  segments = [],
  visualOverlays = [],
  sources = [],
  projectId,
  mediaBaseUrl = '',
}: ExportCompositionProps) {
  const totalDurationSec =
    segments.length > 0 ? segments[segments.length - 1].timelineEndSec : 0

  return (
    <AbsoluteFill style={{ backgroundColor: 'transparent' }}>
      {projectId && visualOverlays.length > 0 ? (
        <VisualOverlayRenderer
          visualOverlays={visualOverlays}
          words={words}
          editedSegments={segments}
          totalDurationSec={totalDurationSec}
          sources={sources}
          projectId={projectId}
          mediaBaseUrl={mediaBaseUrl}
          isExport={true}
        />
      ) : null}
      {captions?.enabled && words.length > 0 ? (
        <CaptionOverlay
          words={words}
          cuts={cuts}
          captions={captions}
          segments={segments}
        />
      ) : null}
    </AbsoluteFill>
  )
}

function CaptionComposition(props: ExportCompositionProps) {
  return <OverlayComposition {...props} />
}

export function RemotionRoot() {
  return (
    <>
      <Composition
        id="VideoComposition"
        component={
          VideoComposition as unknown as React.ComponentType<ExportCompositionProps>
        }
        durationInFrames={30}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={defaultProps}
        calculateMetadata={calculateMetadata}
      />
      <Composition
        id="OverlayComposition"
        component={
          OverlayComposition as unknown as React.ComponentType<ExportCompositionProps>
        }
        durationInFrames={30}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={defaultProps}
        calculateMetadata={calculateMetadata}
      />
      <Composition
        id="CaptionComposition"
        component={
          CaptionComposition as unknown as React.ComponentType<ExportCompositionProps>
        }
        durationInFrames={30}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={defaultProps}
        calculateMetadata={calculateMetadata}
      />
    </>
  )
}
