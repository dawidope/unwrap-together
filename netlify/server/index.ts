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
// Snapshots are written before the sockets are told to come back, so the next instance starts where this one left off.
onShutdown(() => rooms.closeAll(1012, 'Server restarting'))

const demoPhotoPath = fileURLToPath(new URL('../../server/assets/demo-photo.jpg', import.meta.url))

const deps: ApiDeps = {
  store,
  // Rooms and the API share this one instance: a stored reaction clip is said in its room at once.
  onReaction: (id) => rooms.clipArrived(id),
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
    // Pinged every 25 s; a phone that does not answer by the next ping is gone, so its seat frees and the room pauses (or the elf comes back).
    const { socket, response } = upgradeWebSocket(req, { idleTimeout: 25 })
    if ('binaryType' in socket) (socket as { binaryType: string }).binaryType = 'arraybuffer'
    void rooms.attach(url.searchParams.get('gift'), socket as unknown as SocketLike)
    return response
  }
  return (await handleApi(req, deps)) ?? new Response('Not found', { status: 404 })
}

// Rooms live in this instance's memory: a second instance would split a room in two.
export const config: Config = { region: 'cmh', path: ['/api/*', '/ws'], scale: { max: 1 } }
