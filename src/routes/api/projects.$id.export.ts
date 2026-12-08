import { createFileRoute } from '@tanstack/react-router'
import { getExportJob, startProjectExport } from '~/lib/export'
import { getProject } from '~/lib/project-store'

export const Route = createFileRoute('/api/projects/$id/export')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        try {
          const project = await getProject(params.id)
          if (!project) {
            return Response.json(
              { error: 'Project not found' },
              { status: 404 },
            )
          }

          const origin = new URL(request.url).origin
          const { jobId } = await startProjectExport({
            projectId: project.id,
            videoOrigin: origin,
          })

          return Response.json({ jobId }, { status: 202 })
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to start export'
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

          const job = getExportJob(jobId)
          if (!job || job.projectId !== params.id) {
            return Response.json(
              { error: 'Export job not found' },
              { status: 404 },
            )
          }

          return Response.json(job)
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to check export status'
          return Response.json({ error: message }, { status: 400 })
        }
      },
    },
  },
})
