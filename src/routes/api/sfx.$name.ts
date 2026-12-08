import { createFileRoute } from '@tanstack/react-router'
import { createMediaRangeResponse } from '~/lib/media-stream'
import { getGlobalSfxFilePath } from '~/lib/project-store'

export const Route = createFileRoute('/api/sfx/$name')({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const filePath = await getGlobalSfxFilePath(params.name)
        if (!filePath) {
          return new Response('SFX file not found', { status: 404 })
        }

        return createMediaRangeResponse(
          filePath,
          request,
          'SFX file not found on disk',
        )
      },
    },
  },
})
