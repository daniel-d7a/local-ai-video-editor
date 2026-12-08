import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { readGlossary, writeGlossary } from '~/lib/project-store'

const GlossaryBodySchema = z.object({
  content: z.string(),
})

export const Route = createFileRoute('/api/glossary')({
  server: {
    handlers: {
      GET: async () => {
        try {
          const content = await readGlossary()
          return Response.json({ content })
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to read glossary'
          return Response.json({ error: message }, { status: 500 })
        }
      },
      PUT: async ({ request }) => {
        try {
          const body = await request.json()
          const { content } = GlossaryBodySchema.parse(body)
          const saved = await writeGlossary(content)
          return Response.json({ content: saved })
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Failed to save glossary'
          return Response.json({ error: message }, { status: 400 })
        }
      },
    },
  },
})
