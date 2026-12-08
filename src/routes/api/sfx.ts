import { createFileRoute } from '@tanstack/react-router'
import { listGlobalSfx } from '~/lib/project-store'

export const Route = createFileRoute('/api/sfx')({
  server: {
    handlers: {
      GET: async () => {
        const items = await listGlobalSfx()
        return Response.json({ sfx: items })
      },
    },
  },
})
