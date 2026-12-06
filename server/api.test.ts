import { describe, expect, it } from 'vitest'
import { handleApi, sniffImage, type ApiDeps } from './api.ts'
import { MemoryStore } from './store.ts'
import { RateLimiter } from './ratelimit.ts'
import { sha256Hex } from '../shared/ids.ts'
import type { GiftRecord } from './gift.ts'

function setup(limit = 20, demoLimit = 120) {
  const store = new MemoryStore()
  const deps: ApiDeps = {
    store,
    now: () => 1_700_000_000_000,
    limiter: new RateLimiter(limit, 3_600_000, () => 1_700_000_000_000),
    demoLimiter: new RateLimiter(demoLimit, 3_600_000, () => 1_700_000_000_000),
    ip: () => '1.1.1.1',
    demoPhoto: async () => new Uint8Array([1, 2, 3]).buffer,
  }
  return { store, deps }
}

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d])
const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0x24, 0, 0, 0], [...'WEBPVP8 '].map((c) => c.charCodeAt(0))))

function form(over: Record<string, string | File> = {}): FormData {
  const f = new FormData()
  const base: Record<string, string | File> = {
    mode: 'pinata', look: 'kraft-ink', from: 'Ann', to: 'Bob', message: 'Hello there',
    photo: new File([JPEG], 'p.jpg', { type: 'image/jpeg' }),
    ...over,
  }
  for (const [k, v] of Object.entries(base)) f.set(k, v)
  return f
}
const post = (body: FormData) => new Request('http://x/api/gifts', { method: 'POST', body })
const json = (url: string, method: string, body?: unknown) =>
  new Request('http://x' + url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'content-type': 'application/json' } })

async function create(deps: ApiDeps) {
  const res = (await handleApi(post(form()), deps))!
  return (await body(res)) as { id: string; giverKey: string; recipientUrl: string; giverUrl: string }
}
const body = (r: Response | null) => r!.json() as Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any
const frames = ['data:image/jpeg;base64,AAAA']

describe('api', () => {
  it('creates a gift and returns links', async () => {
    const { store, deps } = setup()
    const res = (await handleApi(post(form()), deps))!
    expect(res.status).toBe(201)
    const b = await body(res)
    expect(b.recipientUrl).toBe('/g/' + b.id)
    expect(b.giverUrl).toContain(b.giverKey)
    const g = (await store.getGift(b.id))!
    expect(g.giverKeyHash).toBe(await sha256Hex(b.giverKey))
    expect(g.status).toBe('wrapped')
    expect(await store.getPhoto(b.id)).not.toBeNull()
  })

  it('rejects oversized photo', async () => {
    const { deps } = setup()
    const big = new File([new Uint8Array(2.5 * 1024 * 1024 + 1)], 'p.jpg', { type: 'image/jpeg' })
    const res = (await handleApi(post(form({ photo: big })), deps))!
    expect(res.status).toBe(400)
    expect(typeof (await body(res)).error).toBe('string')
  })

  it('rejects non-image', async () => {
    const { deps } = setup()
    const f = new File(['hi'], 'p.txt', { type: 'text/plain' })
    expect((await handleApi(post(form({ photo: f })), deps))!.status).toBe(400)
  })

  it('rejects a text file declared image/jpeg', async () => {
    const { deps } = setup()
    const f = new File(['<svg onload=alert(1)>'], 'p.jpg', { type: 'image/jpeg' })
    const res = (await handleApi(post(form({ photo: f })), deps))!
    expect(res.status).toBe(400)
    expect((await body(res)).error).toMatch(/JPEG/)
  })

  it('stores a photo as the type its bytes say, and serves it with nosniff', async () => {
    const { deps } = setup()
    const f = new File([PNG], 'p.jpg', { type: 'image/jpeg' })
    const { id } = await body(await handleApi(post(form({ photo: f })), deps))
    const res = (await handleApi(json(`/api/photos/${id}`, 'GET'), deps))!
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('sniffs JPEG, PNG and WebP and nothing else', () => {
    expect(sniffImage(JPEG)).toBe('image/jpeg')
    expect(sniffImage(PNG)).toBe('image/png')
    expect(sniffImage(WEBP)).toBe('image/webp')
    expect(sniffImage(new TextEncoder().encode('GIF89a......'))).toBeNull()
    expect(sniffImage(new Uint8Array([0xff, 0xd8]))).toBeNull()
    expect(sniffImage(new Uint8Array())).toBeNull()
  })

  it('rejects message over 280 chars', async () => {
    const { deps } = setup()
    expect((await handleApi(post(form({ message: 'a'.repeat(281) })), deps))!.status).toBe(400)
  })

  it('404 for unknown gift', async () => {
    const { deps } = setup()
    const res = (await handleApi(json('/api/gifts/abcdefghij', 'GET'), deps))!
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Gift not found' })
  })

  it('public gift hides giverKeyHash', async () => {
    const { deps } = setup()
    const { id } = await create(deps)
    const res = (await handleApi(json('/api/gifts/' + id, 'GET'), deps))!
    expect(res.status).toBe(200)
    const b = await body(res)
    expect(b.giverKeyHash).toBeUndefined()
    expect(b.photoUrl).toBe('/api/photos/' + id)
  })

  it('rate limits after 20 creations', async () => {
    const { deps } = setup()
    for (let i = 0; i < 20; i++) expect((await handleApi(post(form()), deps))!.status).toBe(201)
    expect((await handleApi(post(form()), deps))!.status).toBe(429)
  })

  it('reaction only after opened, only once', async () => {
    const { store, deps } = setup()
    const { id } = await create(deps)
    expect((await handleApi(json('/api/reactions/' + id, 'POST', { frames }), deps))!.status).toBe(403)
    await store.markOpened(id, 'now')
    expect((await handleApi(json('/api/reactions/' + id, 'POST', { frames }), deps))!.status).toBe(201)
    expect((await handleApi(json('/api/reactions/' + id, 'POST', { frames }), deps))!.status).toBe(409)
    expect((await handleApi(json('/api/reactions/' + id, 'POST', { frames: [] }), deps))!.status).toBe(400)
  })

  it('reaction readable only with giver key', async () => {
    const { store, deps } = setup()
    const { id, giverKey } = await create(deps)
    const get = (q: string) => handleApi(json(`/api/reactions/${id}${q}`, 'GET'), deps).then((r) => r!)
    expect((await get('?k=' + giverKey)).status).toBe(404)
    await store.markOpened(id, 'now')
    await handleApi(json('/api/reactions/' + id, 'POST', { frames }), deps)
    expect((await get('')).status).toBe(403)
    expect((await get('?k=wrong')).status).toBe(403)
    const ok = await get('?k=' + giverKey)
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ frames })
  })

  it('non-api path returns null', async () => {
    const { deps } = setup()
    expect(await handleApi(new Request('http://x/g/abc'), deps)).toBeNull()
  })

  it('demo has its own rate limit', async () => {
    const { deps } = setup()
    const demo = () => handleApi(json('/api/demo', 'POST'), deps)
    // Wrapping gifts to the limit leaves the demo open…
    for (let i = 0; i < 20; i++) expect((await handleApi(post(form()), deps))!.status).toBe(201)
    expect((await handleApi(post(form()), deps))!.status).toBe(429)
    // …for 120 demos an hour from one address, and not one more.
    for (let i = 0; i < 120; i++) expect((await demo())!.status).toBe(201)
    expect((await demo())!.status).toBe(429)
  })

  it('demos do not use up the gift limit', async () => {
    const { deps } = setup()
    for (let i = 0; i < 30; i++) expect((await handleApi(json('/api/demo', 'POST'), deps))!.status).toBe(201)
    expect((await handleApi(post(form()), deps))!.status).toBe(201)
  })

  it('demo gift, photo, health', async () => {
    const { deps } = setup()
    const res = (await handleApi(json('/api/demo?mode=box', 'POST'), deps))!
    expect(res.status).toBe(201)
    const { id } = await body(res)
    const g = (await body(await handleApi(json('/api/gifts/' + id, 'GET'), deps))) as GiftRecord
    expect(g.demo).toBe(true)
    expect(g.mode).toBe('box')
    const ph = (await handleApi(json('/api/photos/' + id, 'GET'), deps))!
    expect(ph.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect((await handleApi(json('/api/demo?mode=x', 'POST'), deps))!.status).toBe(400)
    expect(await (await handleApi(json('/api/health', 'GET'), deps))!.json()).toEqual({ ok: true, blobs: true })
    expect((await handleApi(json('/api/nope', 'GET'), deps))!.status).toBe(404)
    expect((await handleApi(json('/api/health', 'POST'), deps))!.status).toBe(405)
  })

  describe('the reaction clip upload', () => {
    const PREFIX = 'data:image/jpeg;base64,'
    const frame = (chars: number) => PREFIX + 'A'.repeat(chars - PREFIX.length)
    async function openedGift() {
      const { store, deps } = setup()
      const { id, giverKey } = await create(deps)
      await store.markOpened(id, 'now')
      const send = (body: unknown) => handleApi(json('/api/reactions/' + id, 'POST', body), deps).then((r) => r!)
      return { store, deps, id, giverKey, send }
    }

    it('takes 30 frames of 120,000 characters each, and gives them back whole', async () => {
      const { deps, id, giverKey, send } = await openedGift()
      const frames = Array.from({ length: 30 }, () => frame(120_000))
      expect((await send({ frames })).status).toBe(201)
      const got = (await handleApi(json(`/api/reactions/${id}?k=${giverKey}`, 'GET'), deps))!
      expect(((await got.json()) as { frames: string[] }).frames).toEqual(frames)
    })

    it('refuses a frame of 120,001 characters', async () => {
      const { store, id, send } = await openedGift()
      expect((await send({ frames: [frame(120_001)] })).status).toBe(400)
      expect((await send({ frames: [frame(100), frame(120_001)] })).status).toBe(400)
      expect(await store.getReaction(id)).toBeNull()
    })

    it('refuses 31 frames, none, and frames that are not JPEG data URLs', async () => {
      const { send } = await openedGift()
      expect((await send({ frames: Array.from({ length: 31 }, () => frame(100)) })).status).toBe(400)
      expect((await send({ frames: [] })).status).toBe(400)
      expect((await send({ frames: ['data:image/png;base64,AAAA'] })).status).toBe(400)
      expect((await send({ frames: [1] })).status).toBe(400)
      expect((await send({})).status).toBe(400)
    })

    it('refuses a body over the total (about 3.6 MB) without keeping anything, whatever is in it', async () => {
      const { store, deps, id } = await openedGift()
      const post = (body: string, headers: Record<string, string> = {}) =>
        handleApi(new Request('http://x/api/reactions/' + id, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body }), deps).then((r) => r!)
      // Legal frames, padded past the total with white space.
      const padded = JSON.stringify({ frames: [frame(100)] }) + ' '.repeat(3_700_000)
      expect((await post(padded)).status).toBe(413)
      // A content-length that already says so is refused unread.
      expect((await post('{}', { 'content-length': '5000000' })).status).toBe(413)
      // One huge frame: over the total before it is ever looked at.
      expect((await post(JSON.stringify({ frames: [frame(4_000_000)] }))).status).toBe(413)
      expect(await store.getReaction(id)).toBeNull()
      // A body that is not JSON is still a plain 400.
      expect((await post('nope')).status).toBe(400)
    })

    it('tells the room a clip is stored: on the upload, and on a second one that finds it there; never on a refusal', async () => {
      const { deps, id, send } = await openedGift()
      const told: string[] = []
      deps.onReaction = (gid) => void told.push(gid)
      expect((await send({ frames: [frame(120_001)] })).status).toBe(400)
      expect((await send({ frames: [] })).status).toBe(400)
      expect(told).toEqual([])
      expect((await send({ frames: [frame(100)] })).status).toBe(201)
      expect(told).toEqual([id])
      expect((await send({ frames: [frame(100)] })).status).toBe(409)
      expect(told).toEqual([id, id])
      // A room that cannot be told does not fail the upload.
      const other = await openedGift()
      other.deps.onReaction = () => { throw new Error('no room') }
      expect((await other.send({ frames: [frame(100)] })).status).toBe(201)
    })
  })
})
