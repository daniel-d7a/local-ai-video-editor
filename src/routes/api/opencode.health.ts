import { createFileRoute } from '@tanstack/react-router'
import { checkOpencodeHealth } from '~/lib/opencode'

export const Route = createFileRoute('/api/opencode/health')({
  server: {
    handlers: {
      GET: async () => {
        const health = await checkOpencodeHealth()
        return Response.json(health)
      },
    },
  },
})
