import { createFileRoute } from '@tanstack/react-router'
import { getProject, updateProject } from '~/lib/project-store'
import { UpdateProjectInputSchema } from '~/lib/schema'

export const Route = createFileRoute('/api/projects/$id')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          const project = await getProject(params.id)
          if (!project) {
            return Response.json({ error: 'Project not found' }, { status: 404 })
          }
          return Response.json({ project })
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to load project'
          return Response.json({ error: message }, { status: 400 })
        }
      },
      PATCH: async ({ params, request }) => {
        try {
          const body = await request.json()
          const patch = UpdateProjectInputSchema.parse(body)
          const project = await updateProject(params.id, patch)
          if (!project) {
            return Response.json({ error: 'Project not found' }, { status: 404 })
          }
          return Response.json({ project })
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to update project'
          return Response.json({ error: message }, { status: 400 })
        }
      },
    },
  },
})
