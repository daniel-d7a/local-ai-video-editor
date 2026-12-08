import { createFileRoute } from '@tanstack/react-router'
import { getAnalyzeJob, startAnalyzeJob } from '~/lib/analyze-job'
import { type AnalyzeRequest, AnalyzeRequestSchema } from '~/lib/schema'

export const Route = createFileRoute('/api/projects/$id/analyze')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        try {
          let parsedBody: AnalyzeRequest = {}
          const contentType = request.headers.get('content-type') || ''
          if (contentType.includes('application/json')) {
            const rawText = await request.text()
            if (rawText.trim()) {
              parsedBody = AnalyzeRequestSchema.parse(JSON.parse(rawText))
            }
          }

          const { jobId } = await startAnalyzeJob(params.id, parsedBody)
          return Response.json({ jobId }, { status: 202 })
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : 'Failed to start speech analysis'
          return Response.json({ error: message }, { status: 400 })
        }
      },
      GET: async ({ params, request }) => {
        try {
          const url = new URL(request.url)
          const jobId = url.searchParams.get('jobId')?.trim()
          if (!jobId) {
            return Response.json(
              { error: 'Missing jobId query parameter' },
              { status: 400 },
            )
          }

          const job = getAnalyzeJob(jobId)
          if (!job || job.projectId !== params.id) {
            return Response.json(
              { error: 'Analysis job not found' },
              { status: 404 },
            )
          }

          return Response.json(job)
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : 'Failed to check analysis status'
          return Response.json({ error: message }, { status: 400 })
        }
      },
    },
  },
})
