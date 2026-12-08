import { createFileRoute } from '@tanstack/react-router'
import { createMediaRangeResponse } from '~/lib/media-stream'
import { getProject } from '~/lib/project-store'

export const Route = createFileRoute('/api/projects/$id/video')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const project = await getProject(params.id)
        if (!project) {
          return new Response('Project not found', { status: 404 })
        }

        return createMediaRangeResponse(
          project.sourceVideo.path,
          request,
          'Source video file not found on disk',
        )
      },
    },
  },
})
