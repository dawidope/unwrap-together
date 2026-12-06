import { GIFT_ID_RE, newGiftId, newGiverKey, sha256Hex } from '../shared/ids.ts'
import type { LookId, Mode } from '../shared/protocol.ts'
import { MAX_REACTION_BODY_BYTES, MAX_REACTION_FRAMES, MAX_REACTION_FRAME_CHARS } from '../shared/rules.ts'
import { toPublic, type GiftRecord } from './gift.ts'
import type { RateLimiter } from './ratelimit.ts'
import type { Store } from './store.ts'

export interface ApiDeps {
  store: Store; now(): number; ip(req: Request): string; demoPhoto(): Promise<ArrayBuffer>
  /** Gifts people wrap. */
  limiter: RateLimiter
  /** Demo gifts count apart, and far more generously: a room of judges may share one address. */
  demoLimiter: RateLimiter
  /** A reaction clip for this gift is in the store (just stored, or found there already): the gift's room is told. */
  onReaction?(id: string): void | Promise<void>
}

export const MAX_PHOTO_BYTES = 2.5 * 1024 * 1024
const MODES: readonly string[] = ['box', 'pinata']
const LOOKS: readonly string[] = ['bone-cinnabar', 'kraft-ink', 'fir-brass', 'midnight-snow']
const PHOTO_TYPES: readonly string[] = ['image/jpeg', 'image/webp', 'image/png']
const ID_RE = GIFT_ID_RE
const FRAME_PREFIX = 'data:image/jpeg;base64,'
const DEMO_MESSAGE = 'Some gifts take two to open. Thanks for holding on — merry Christmas!'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const err = (message: string, status = 400) => json({ error: message }, status)

/** The image type the bytes themselves say, whatever the upload claims: JPEG, PNG or WebP, else null. */
export function sniffImage(b: Uint8Array): string | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'image/png'
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return null
}

async function createGift(deps: ApiDeps, g: Omit<GiftRecord, 'id' | 'giverKeyHash' | 'createdAt' | 'status'>, photo: ArrayBuffer, type: string) {
  const id = newGiftId()
  const giverKey = newGiverKey()
  await deps.store.putPhoto(id, photo, type)
  await deps.store.putGift({
    ...g, id, giverKeyHash: await sha256Hex(giverKey),
    createdAt: new Date(deps.now()).toISOString(), status: 'wrapped',
  })
  return json({ id, giverKey, recipientUrl: '/g/' + id, giverUrl: `/g/${id}?k=${giverKey}` }, 201)
}

async function postGift(req: Request, deps: ApiDeps) {
  if (!(req.headers.get('content-type') ?? '').includes('multipart/form-data')) return err('Expected a multipart form.')
  if (!deps.limiter.allow(deps.ip(req))) return err('Too many gifts, try again later.', 429)
  let form: FormData
  try { form = await req.formData() } catch { return err('Could not read the form.') }
  const text = (k: string) => { const v = form.get(k); return typeof v === 'string' ? v.trim() : '' }
  const mode = text('mode'), look = text('look'), from = text('from'), to = text('to'), message = text('message'), note = text('note')
  if (!MODES.includes(mode)) return err('Mode must be box or pinata.')
  if (!LOOKS.includes(look)) return err('Unknown wrapping look.')
  if (from.length < 1 || from.length > 40) return err('"From" must be 1 to 40 characters.')
  if (to.length < 1 || to.length > 40) return err('"To" must be 1 to 40 characters.')
  if (message.length < 1 || message.length > 280) return err('Message must be 1 to 280 characters.')
  if (note.length > 120) return err('Note must be at most 120 characters.')
  const photo = form.get('photo')
  if (!(photo instanceof File)) return err('A photo is required.')
  if (!PHOTO_TYPES.includes(photo.type)) return err('Photo must be a JPEG, WebP or PNG image.')
  if (photo.size > MAX_PHOTO_BYTES) return err('Photo must be 2.5 MB or smaller.')
  const bytes = await photo.arrayBuffer()
  // The declared type is only a claim: the bytes have to be one of the three images too, and are stored as what they are.
  const type = sniffImage(new Uint8Array(bytes))
  if (!type) return err('Photo must be a JPEG, WebP or PNG image.')
  const g: Parameters<typeof createGift>[1] = { mode: mode as Mode, look: look as LookId, from, to, message }
  if (note) g.note = note
  return createGift(deps, g, bytes, type)
}

async function postDemo(req: Request, url: URL, deps: ApiDeps) {
  const mode = url.searchParams.get('mode') ?? 'pinata'
  if (!MODES.includes(mode)) return err('Mode must be box or pinata.')
  if (!deps.demoLimiter.allow(deps.ip(req))) return err('Too many demo gifts, try again later.', 429)
  return createGift(
    deps,
    { mode: mode as Mode, look: 'bone-cinnabar', from: 'The Elves', to: 'You', message: DEMO_MESSAGE, demo: true },
    await deps.demoPhoto(), 'image/jpeg',
  )
}

/**
 * The request's body as text, read no further than `max` bytes: null once it is longer than that
 * (whatever its content-length says, or does not say).
 */
async function textUpTo(req: Request, max: number): Promise<string | null> {
  if (Number(req.headers.get('content-length') ?? 0) > max) return null
  if (!req.body) return ''
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      void reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const c of chunks) { all.set(c, at); at += c.byteLength }
  return new TextDecoder().decode(all)
}

async function postReaction(req: Request, id: string, deps: ApiDeps) {
  const gift = await deps.store.getGift(id)
  if (!gift) return err('Gift not found', 404)
  if (gift.status !== 'opened') return err('The gift has not been opened yet.', 403)
  let text: string | null
  try { text = await textUpTo(req, MAX_REACTION_BODY_BYTES) } catch { return err('Could not read the clip.') }
  if (text === null) return err('The clip is too big.', 413)
  let body: unknown
  try { body = JSON.parse(text) } catch { return err('Expected JSON.') }
  const frames = (body as { frames?: unknown } | null)?.frames
  if (!Array.isArray(frames) || frames.length < 1 || frames.length > MAX_REACTION_FRAMES) return err(`Send 1 to ${MAX_REACTION_FRAMES} frames.`)
  if (!frames.every((f) => typeof f === 'string' && f.startsWith(FRAME_PREFIX) && f.length <= MAX_REACTION_FRAME_CHARS)) return err(`Frames must be JPEG data URLs of at most ${MAX_REACTION_FRAME_CHARS} characters.`)
  const stored = await deps.store.putReaction(id, frames as string[])
  // Either way there is a clip in the store now. The room hears it from here, not from the page that
  // sent it: that page may be gone before it could say so.
  try { await deps.onReaction?.(id) } catch { /* the room finds it in the store when it is next loaded */ }
  return stored ? json({ ok: true }, 201) : err('A reaction already exists.', 409)
}

async function getReaction(url: URL, id: string, deps: ApiDeps) {
  const gift = await deps.store.getGift(id)
  if (!gift) return err('Gift not found', 404)
  const k = url.searchParams.get('k')
  if (!k || (await sha256Hex(k)) !== gift.giverKeyHash) return err('Forbidden', 403)
  const frames = await deps.store.getReaction(id)
  return frames ? json({ frames }) : err('No reaction yet', 404)
}

export async function handleApi(req: Request, deps: ApiDeps): Promise<Response | null> {
  const url = new URL(req.url)
  if (!url.pathname.startsWith('/api/')) return null
  const parts = url.pathname.split('/').filter(Boolean).slice(1) // after "api"
  const [res, id] = parts
  const m = req.method
  const only = (method: string, run: () => Promise<Response>) => (m === method ? run() : err('Method not allowed', 405))
  const withId = (method: string, run: (id: string) => Promise<Response>) =>
    parts.length !== 2 || !ID_RE.test(id) ? err('Not found', 404) : only(method, () => run(id))

  switch (res) {
    case 'health':
      if (parts.length !== 1) break
      return only('GET', async () => {
        try { return json({ ok: true, blobs: await deps.store.ping() }) } catch { return json({ ok: true, blobs: false }) }
      })
    case 'demo':
      if (parts.length !== 1) break
      return only('POST', () => postDemo(req, url, deps))
    case 'gifts':
      if (parts.length === 1) return only('POST', () => postGift(req, deps))
      return withId('GET', async (gid) => {
        const g = await deps.store.getGift(gid)
        return g ? json(toPublic(g)) : err('Gift not found', 404)
      })
    case 'photos':
      return withId('GET', async (pid) => {
        const p = await deps.store.getPhoto(pid)
        if (!p) return err('Photo not found', 404)
        return new Response(p.bytes, {
          headers: { 'content-type': p.type, 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=31536000, immutable' },
        })
      })
    case 'reactions':
      if (parts.length === 2 && ID_RE.test(id) && m === 'POST') return postReaction(req, id, deps)
      return withId('GET', (rid) => getReaction(url, rid, deps))
  }
  return err('Not found', 404)
}
