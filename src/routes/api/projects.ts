import { createFileRoute } from '@tanstack/react-router'
import {
  createProject,
  createProjectFromFile,
  listProjects,
} from '~/lib/project-store'
import { AspectRatioSchema, CreateProjectInputSchema } from '~/lib/schema'

export const Route = createFileRoute('/api/projects')({
  server: {
    handlers: {
      GET: async () => {
        const projects = await listProjects()
        return Response.json({ projects })
      },
      POST: async ({ request }) => {
        try {
          const contentType = request.headers.get('content-type') ?? ''

          if (contentType.includes('multipart/form-data')) {
            const formData = await request.formData()
            const name = String(formData.get('name') ?? '')
            const aspectRatio = AspectRatioSchema.parse(
              formData.get('aspectRatio') ?? '9:16',
            )
            const file = formData.get('videoFile')
            if (!(file instanceof File)) {
              return Response.json(
                { error: 'Please select a video file' },
                { status: 400 },
              )
            }
            const project = await createProjectFromFile({
              name,
              aspectRatio,
              file,
            })
            return Response.json({ project }, { status: 201 })
          }

          const body = await request.json()
          const input = CreateProjectInputSchema.parse(body)
          const project = await createProject(input)
          return Response.json({ project }, { status: 201 })
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to create project'
          return Response.json({ error: message }, { status: 400 })
        }
      },
    },
  },
})
