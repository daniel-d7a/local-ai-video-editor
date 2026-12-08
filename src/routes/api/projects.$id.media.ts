import { createFileRoute } from '@tanstack/react-router'
import { addMediaFileToProject, getProject } from '~/lib/project-store'

export const Route = createFileRoute('/api/projects/$id/media')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const project = await getProject(params.id)
        if (!project) {
          return Response.json({ error: 'Project not found' }, { status: 404 })
        }
        return Response.json({ sources: project.sources })
      },
      POST: async ({ params, request }) => {
        try {
          const contentType = request.headers.get('content-type') ?? ''
          if (!contentType.includes('multipart/form-data')) {
            return Response.json(
              { error: 'Expected multipart/form-data upload' },
              { status: 400 },
            )
          }

          const formData = await request.formData()
          const file = formData.get('file') ?? formData.get('mediaFile')
          if (!(file instanceof File)) {
            return Response.json(
              { error: 'Please provide a media file under "file"' },
              { status: 400 },
            )
          }

          const result = await addMediaFileToProject(params.id, file)
          return Response.json(result, { status: 201 })
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to upload media'
          const status = message === 'Project not found' ? 404 : 400
          return Response.json({ error: message }, { status })
        }
      },
    },
  },
})
