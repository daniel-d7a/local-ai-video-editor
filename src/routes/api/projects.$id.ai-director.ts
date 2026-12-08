import crypto from 'node:crypto'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { logInfo } from '~/lib/logger'
import {
  type ProposedAiDirectorPatch,
  runAiDirectorPatch,
} from '~/lib/opencode'
import {
  getProject,
  listGlobalSfx,
  readGlossary,
} from '~/lib/project-store'

const AiDirectorRequestSchema = z.object({
  mode: z.enum(['auto-suggest', 'prompt']),
  prompt: z.string().trim().optional(),
})

export const Route = createFileRoute('/api/projects/$id/ai-director')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        try {
          let rawBody: unknown
          try {
            rawBody = await request.json()
          } catch {
            return Response.json(
              { error: 'Invalid JSON request body' },
              { status: 400 },
            )
          }

          const parsed = AiDirectorRequestSchema.safeParse(rawBody)
          if (!parsed.success) {
            return Response.json(
              {
                error:
                  parsed.error.issues[0]?.message ??
                  'Invalid AI director request payload',
              },
              { status: 400 },
            )
          }

          const { mode, prompt } = parsed.data
          logInfo('ai-director', 'Running AI Director patch', {
            projectId: params.id,
            mode,
            hasPrompt: Boolean(prompt),
          })
          if (mode === 'prompt' && !prompt) {
            return Response.json(
              { error: 'Prompt is required when mode is "prompt"' },
              { status: 400 },
            )
          }

          const project = await getProject(params.id)
          if (!project) {
            return Response.json(
              { error: 'Project not found' },
              { status: 404 },
            )
          }

          const activeWords = project.words.filter((w) => !w.deleted)
          if (activeWords.length === 0) {
            return Response.json(
              {
                error:
                  'No active transcript words found. Run speech analysis before using AI Director.',
              },
              { status: 400 },
            )
          }

          const [glossaryText, sfxItems] = await Promise.all([
            readGlossary(),
            listGlobalSfx(),
          ])

          const rawPatch = await runAiDirectorPatch({
            words: project.words,
            cuts: project.cuts,
            sfxNames: sfxItems.map((item) => item.name),
            mode,
            prompt,
            glossaryText,
          })

          const wordById = new Map(activeWords.map((w) => [w.id, w]))
          const cutById = new Map(project.cuts.map((c) => [c.id, c]))
          const sfxByName = new Map(sfxItems.map((s) => [s.name, s]))

          const patch: ProposedAiDirectorPatch = {
            mode,
            ...(prompt ? { prompt } : {}),
            visualOverlays: rawPatch.visualOverlays.map((item) => {
              const id = `overlay-${crypto.randomUUID().slice(0, 8)}`
              const anchorWord = wordById.get(item.anchorWordId)
              const timelineStartSec = Math.max(
                0,
                Math.round(
                  ((anchorWord?.startSec ?? 0) + (item.anchorOffsetSec ?? 0)) *
                    1000,
                ) / 1000,
              )

              return {
                id,
                status: 'pending',
                reason: item.reason,
                overlay: {
                  id,
                  kind: item.kind,
                  anchorWordId: item.anchorWordId,
                  ...(item.anchorOffsetSec !== undefined
                    ? { anchorOffsetSec: item.anchorOffsetSec }
                    : {}),
                  timelineStartSec,
                  durationSec: item.durationSec,
                  layout: item.layout,
                  animation: item.animation,
                  ...(item.sfxAssetId ? { sfxAssetId: item.sfxAssetId } : {}),
                  ...(item.kind === 'diagram' && item.diagram
                    ? { diagram: item.diagram }
                    : {}),
                  ...(item.kind === 'placeholder' && item.placeholder
                    ? { placeholder: item.placeholder }
                    : {}),
                  aiReview: {
                    status: 'pending',
                    reason: item.reason,
                  },
                },
              }
            }),
            cutPolish: rawPatch.cutPolish.map((item) => {
              const cut = cutById.get(item.cutId)
              return {
                id: `polish-${crypto.randomUUID().slice(0, 8)}`,
                status: 'pending',
                cutId: item.cutId,
                zoomPreset: item.zoomPreset,
                ...(item.cutSfxAssetId
                  ? { cutSfxAssetId: item.cutSfxAssetId }
                  : {}),
                reason: item.reason,
                ...(cut ? { startSec: cut.start, endSec: cut.end } : {}),
              }
            }),
            sfxClips: rawPatch.sfxClips.map((item) => {
              const id = `sfx-${crypto.randomUUID().slice(0, 8)}`
              const anchorWord = wordById.get(item.anchorWordId)
              const sfxMeta = sfxByName.get(item.assetName)
              const timelineStartSec = Math.max(
                0,
                Math.round(
                  ((anchorWord?.startSec ?? 0) + (item.anchorOffsetSec ?? 0)) *
                    1000,
                ) / 1000,
              )

              return {
                id,
                status: 'pending',
                reason: item.reason,
                clip: {
                  id,
                  assetPath: item.assetName,
                  label: item.label,
                  anchorWordId: item.anchorWordId,
                  ...(item.anchorOffsetSec !== undefined
                    ? { anchorOffsetSec: item.anchorOffsetSec }
                    : {}),
                  timelineStartSec,
                  durationSec:
                    item.durationSec || sfxMeta?.durationSec || 1,
                  volume: 0.8,
                  fadeInSec: 0,
                  fadeOutSec: 0,
                  autoDuck: false,
                  muted: false,
                },
              }
            }),
          }

          return Response.json({ patch })
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'AI Director failed'
          return Response.json({ error: message }, { status: 500 })
        }
      },
    },
  },
})
