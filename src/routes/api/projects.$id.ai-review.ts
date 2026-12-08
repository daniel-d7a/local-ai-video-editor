import crypto from 'node:crypto'
import { createFileRoute } from '@tanstack/react-router'
import { logError, logInfo } from '~/lib/logger'
import { runAiTranscriptReview } from '~/lib/opencode'
import { getProject, readGlossary, updateProject } from '~/lib/project-store'
import type { CutSegment } from '~/lib/schema'

export const Route = createFileRoute('/api/projects/$id/ai-review')({
  server: {
    handlers: {
      POST: async ({ params }) => {
        try {
          const project = await getProject(params.id)
          if (!project) {
            return Response.json(
              { error: 'Project not found' },
              { status: 404 },
            )
          }

          if (project.words.length === 0) {
            return Response.json(
              {
                error:
                  'No transcript words found. Run speech analysis before AI review.',
              },
              { status: 400 },
            )
          }

          const glossaryText = await readGlossary()
          logInfo('ai-review', 'Running AI transcript review', {
            projectId: project.id,
            wordCount: project.words.length,
          })
          const review = await runAiTranscriptReview(
            project.words,
            glossaryText,
          )

          const wordById = new Map(project.words.map((w) => [w.id, w]))

          // Preserve all non-pending cuts and non-retake cuts; replace prior pending retakes
          const preservedCuts = project.cuts.filter(
            (c) => !(c.reason === 'retake' && c.status === 'pending'),
          )

          const newRetakeCuts: CutSegment[] = []
          for (const retake of review.retakes) {
            const startWord = wordById.get(retake.startWordId)
            const endWord = wordById.get(retake.endWordId)
            if (!startWord || !endWord) continue

            const start = Math.min(startWord.startSec, endWord.startSec)
            const end = Math.max(startWord.endSec, endWord.endSec)
            if (end <= start) continue

            const alreadyExists = preservedCuts.some(
              (c) =>
                c.reason === 'retake' &&
                Math.abs(c.start - start) < 0.01 &&
                Math.abs(c.end - end) < 0.01,
            )
            if (alreadyExists) continue

            newRetakeCuts.push({
              id: `retake-${crypto.randomUUID().slice(0, 8)}`,
              start,
              end,
              reason: 'retake',
              status: 'pending',
              enabled: false,
              zoomPreset: 'none',
              note: retake.reason,
            })
          }

          const fixByWordId = new Map(
            review.spellingFixes.map((fix) => [
              fix.wordId,
              fix.suggestedText.trim(),
            ]),
          )

          let spellingFixCount = 0
          const nextWords = project.words.map((word) => {
            const suggestedText = fixByWordId.get(word.id)
            if (suggestedText && suggestedText !== word.displayText) {
              spellingFixCount += 1
              return {
                ...word,
                aiFix: {
                  suggestedText,
                  status: 'pending' as const,
                },
              }
            }
            return word
          })

          const nextCuts = [...preservedCuts, ...newRetakeCuts].sort(
            (a, b) => a.start - b.start || a.end - b.end,
          )

          const updatedProject = await updateProject(project.id, {
            cuts: nextCuts,
            words: nextWords,
          })

          if (!updatedProject) {
            return Response.json(
              { error: 'Project not found during update' },
              { status: 404 },
            )
          }

          return Response.json({
            project: updatedProject,
            summary: {
              retakeCount: newRetakeCuts.length,
              spellingFixCount,
            },
          })
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'AI review failed'
          return Response.json({ error: message }, { status: 500 })
        }
      },
    },
  },
})
