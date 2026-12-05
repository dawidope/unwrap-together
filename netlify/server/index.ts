import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { getContext, onShutdown, upgradeWebSocket, type Config } from '@netlify/server'
import { handleApi, type ApiDeps } from '../../server/api.ts'
import { RateLimiter } from '../../server/ratelimit.ts'
import { Rooms, type SocketLike } from '../../server/rooms.ts'
import { BlobsStore } from '../../server/store.ts'

const store = new BlobsStore()
const now = () => Date.now()
const rooms = new Rooms({ store, now, random: Math.random, setInterval })
onShutdown(() => rooms.closeAll(1012, 'Server restarting'))

const demoPhotoPath = fileURLToPath(new URL('../../server/assets/demo-photo.jpg', import.meta.url))

const deps: ApiDeps = {
  store,
  now,
  limiter: new RateLimiter(20, 3_600_000, now),
  demoLimiter: new RateLimiter(120, 3_600_000, now),
  ip: (req) => {
    try {
      const ip = getContext().ip
      if (ip) return ip
    } catch { /* outside request context */ }
    return req.headers.get('x-nf-client-connection-ip') ?? 'unknown'
  },
  demoPhoto: async () => {
    const buf = await readFile(demoPhotoPath)
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
  },
}

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url)
  if (req.headers.get('upgrade')?.toLowerCase() === 'websocket' && url.pathname === '/ws') {
    const { socket, response } = upgradeWebSocket(req)
    if ('binaryType' in socket) (socket as { binaryType: string }).binaryType = 'arraybuffer'
    void rooms.attach(url.searchParams.get('gift'), socket as unknown as SocketLike)
    return response
  }
  return (await handleApi(req, deps)) ?? new Response('Not found', { status: 404 })
}

export const config: Config = { region: 'cmh', path: ['/api/*', '/ws'] }
