import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildUnifiedTimeline,
  getUnifiedWordSourceTime,
  getVideo1Clips,
  mapWordsToUnifiedTimeline,
} from '../cuts.ts'
import { ProjectSchema } from '../schema.ts'

function makeMultiClipProject() {
  return ProjectSchema.parse({
    id: 'test-multi-clip',
    name: 'Multi Clip Test',
    aspectRatio: '9:16',
    fps: 30,
    sourceVideo: {
      path: '/tmp/clip1.mp4',
      durationSec: 10,
      width: 1080,
      height: 1920,
      cropOffsetX: 0,
    },
    sources: [
      {
        id: 'src-1',
        label: 'clip1.mp4',
        path: '/tmp/clip1.mp4',
        kind: 'video',
        durationSec: 10,
        width: 1080,
        height: 1920,
        cropOffsetX: -0.2,
      },
      {
        id: 'src-2',
        label: 'clip2.mp4',
        path: '/tmp/clip2.mp4',
        kind: 'video',
        durationSec: 12,
        width: 1080,
        height: 1920,
        cropOffsetX: 0.4,
      },
    ],
    videoClips: [
      {
        id: 'clip-2',
        sourceId: 'src-2',
        track: 'video1',
        sourceStartSec: 2,
        sourceEndSec: 10,
        orderIndex: 1,
        muteAudio: false,
        zoomPreset: '1.1x',
      },
      {
        id: 'clip-1',
        sourceId: 'src-1',
        track: 'video1',
        sourceStartSec: 0,
        sourceEndSec: 10,
        orderIndex: 0,
        muteAudio: false,
        zoomPreset: 'none',
      },
    ],
    cuts: [
      {
        id: 'cut-1',
        sourceId: 'src-1',
        start: 3,
        end: 5,
        reason: 'silence',
        status: 'active',
        enabled: true,
        zoomPreset: 'none',
      },
      {
        id: 'cut-2',
        sourceId: 'src-2',
        start: 4,
        end: 6,
        reason: 'manual',
        status: 'active',
        enabled: true,
        zoomPreset: 'none',
      },
      {
        id: 'cut-2-outside',
        sourceId: 'src-2',
        start: 0,
        end: 1.5,
        reason: 'silence',
        status: 'active',
        enabled: true,
        zoomPreset: 'none',
      },
    ],
    words: [
      {
        id: 'src-1-w-0',
        sourceId: 'src-1',
        rawText: 'مرحبا',
        displayText: 'مرحبا',
        startSec: 1,
        endSec: 1.8,
        deleted: false,
      },
      {
        id: 'src-2-w-0',
        sourceId: 'src-2',
        rawText: 'أهلا',
        displayText: 'أهلا',
        startSec: 7,
        endSec: 7.9,
        deleted: false,
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  })
}

test('buildUnifiedTimeline handles 2 sequential Video 1 clips in edited mode', () => {
  const project = makeMultiClipProject()
  const timeline = buildUnifiedTimeline(project, 'edited')

  // clip-1: [0, 10] minus [3, 5] => [0, 3] (3s) + [5, 10] (5s) = 8s
  // clip-2: [2, 10] minus [4, 6] => [2, 4] (2s) + [6, 10] (4s) = 6s
  // Total edited = 14s, total full = 10 + 8 = 18s
  assert.equal(timeline.sourceDurationSec, 18)
  assert.equal(timeline.totalDurationSec, 14)
  assert.equal(timeline.segments.length, 4)

  assert.deepEqual(
    timeline.segments.map((s) => ({
      clipId: s.clipId,
      sourceId: s.sourceId,
      videoSrc: s.videoSrc,
      cropOffsetX: s.cropOffsetX,
      sourceStartSec: s.sourceStartSec,
      sourceEndSec: s.sourceEndSec,
      timelineStartSec: s.timelineStartSec,
      timelineEndSec: s.timelineEndSec,
    })),
    [
      {
        clipId: 'clip-1',
        sourceId: 'src-1',
        videoSrc: '/api/projects/test-multi-clip/media/src-1',
        cropOffsetX: -0.2,
        sourceStartSec: 0,
        sourceEndSec: 3,
        timelineStartSec: 0,
        timelineEndSec: 3,
      },
      {
        clipId: 'clip-1',
        sourceId: 'src-1',
        videoSrc: '/api/projects/test-multi-clip/media/src-1',
        cropOffsetX: -0.2,
        sourceStartSec: 5,
        sourceEndSec: 10,
        timelineStartSec: 3,
        timelineEndSec: 8,
      },
      {
        clipId: 'clip-2',
        sourceId: 'src-2',
        videoSrc: '/api/projects/test-multi-clip/media/src-2',
        cropOffsetX: 0.4,
        sourceStartSec: 2,
        sourceEndSec: 4,
        timelineStartSec: 8,
        timelineEndSec: 10,
      },
      {
        clipId: 'clip-2',
        sourceId: 'src-2',
        videoSrc: '/api/projects/test-multi-clip/media/src-2',
        cropOffsetX: 0.4,
        sourceStartSec: 6,
        sourceEndSec: 10,
        timelineStartSec: 10,
        timelineEndSec: 14,
      },
    ],
  )
})

test('buildUnifiedTimeline handles 2 sequential Video 1 clips in full mode and maps cuts', () => {
  const project = makeMultiClipProject()
  const timeline = buildUnifiedTimeline(project, 'full')

  assert.equal(timeline.sourceDurationSec, 18)
  assert.equal(timeline.totalDurationSec, 18)
  assert.equal(timeline.segments.length, 2)

  assert.equal(timeline.segments[0].clipId, 'clip-1')
  assert.equal(timeline.segments[0].timelineStartSec, 0)
  assert.equal(timeline.segments[0].timelineEndSec, 10)

  assert.equal(timeline.segments[1].clipId, 'clip-2')
  assert.equal(timeline.segments[1].sourceStartSec, 2)
  assert.equal(timeline.segments[1].sourceEndSec, 10)
  assert.equal(timeline.segments[1].timelineStartSec, 10)
  assert.equal(timeline.segments[1].timelineEndSec, 18)

  // cut-1 on src-1 [3, 5] => [3, 5]
  // cut-2 on src-2 [4, 6] => 10 + (4-2) = 12 to 14
  // cut-2-outside [0, 1.5] is outside clip-2 [2, 10] => excluded
  assert.equal(timeline.activeCuts.length, 2)
  assert.equal(timeline.activeCuts[0].start, 3)
  assert.equal(timeline.activeCuts[0].end, 5)
  assert.equal(timeline.activeCuts[1].start, 12)
  assert.equal(timeline.activeCuts[1].end, 14)
})

test('mapWordsToUnifiedTimeline and getUnifiedWordSourceTime map words across clips', () => {
  const project = makeMultiClipProject()
  const edited = buildUnifiedTimeline(project, 'edited')
  const video1Clips = getVideo1Clips(project)

  const mapped = mapWordsToUnifiedTimeline(project, edited.segments, 'edited')
  assert.equal(mapped.length, 2)
  assert.equal(mapped[0].word.id, 'src-1-w-0')
  assert.equal(mapped[0].timelineStartSec, 1)
  assert.equal(mapped[0].unifiedFullStartSec, 1)

  // src-2 word at 7..7.9s: in clip-2 [2, 10], cut [4, 6] removed 2s, so edited start = 10 + (7 - 6) = 11s
  // full start = 10 + (7 - 2) = 15s
  assert.equal(mapped[1].word.id, 'src-2-w-0')
  assert.equal(mapped[1].timelineStartSec, 11)
  assert.equal(mapped[1].unifiedFullStartSec, 15)

  const pos = getUnifiedWordSourceTime(project.words[1], video1Clips)
  assert.ok(pos)
  assert.equal(pos.unifiedFullStartSec, 15)
  assert.equal(pos.clip.clip.id, 'clip-2')
})
