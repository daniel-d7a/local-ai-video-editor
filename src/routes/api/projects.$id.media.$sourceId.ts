import { createFileRoute } from '@tanstack/react-router'
import { createMediaRangeResponse } from '~/lib/media-stream'
import { getProject, removeMediaSource } from '~/lib/project-store'

export const Route = createFileRoute('/api/projects/$id/media/$sourceId')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const project = await getProject(params.id)
        if (!project) {
          return new Response('Project not found', { status: 404 })
        }

        const source = project.sources.find((s) => s.id === params.sourceId)
        if (!source) {
          return new Response('Media source not found', { status: 404 })
        }

        return createMediaRangeResponse(
          source.path,
          request,
          'Media source file not found on disk',
        )
      },
      DELETE: async ({ params }) => {
        const updated = await removeMediaSource(params.id, params.sourceId)
        if (!updated) {
          return Response.json({ error: 'Project not found' }, { status: 404 })
        }
        return Response.json({ project: updated })
      },
    },
  },
})
