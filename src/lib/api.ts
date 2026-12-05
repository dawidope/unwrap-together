import type { GiftPublic, LookId, Mode } from '../../shared/protocol'

export interface CreatedGift { id: string; giverKey: string; recipientUrl: string; giverUrl: string }

/** A non-2xx answer from the API. `message` is the server's own `error` sentence when it sent one. */
export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function readJson<T>(res: Response): Promise<T> {
  if (res.ok) return (await res.json()) as T
  let message = `Request failed (${res.status})`
  try {
    const body = (await res.json()) as { error?: unknown }
    if (typeof body.error === 'string' && body.error) message = body.error
  } catch { /* not JSON: keep the generic message */ }
  throw new ApiError(res.status, message)
}

export async function createGift(f: {
  mode: Mode; look: LookId; from: string; to: string; message: string; note?: string; photo: Blob
}): Promise<CreatedGift> {
  const form = new FormData()
  form.set('mode', f.mode)
  form.set('look', f.look)
  form.set('from', f.from)
  form.set('to', f.to)
  form.set('message', f.message)
  if (f.note) form.set('note', f.note)
  form.set('photo', f.photo, 'photo.jpg')
  return readJson<CreatedGift>(await fetch('/api/gifts', { method: 'POST', body: form }))
}

export async function getGift(id: string): Promise<GiftPublic> {
  return readJson<GiftPublic>(await fetch(`/api/gifts/${encodeURIComponent(id)}`))
}

export async function createDemo(mode: Mode): Promise<CreatedGift> {
  return readJson<CreatedGift>(await fetch(`/api/demo?mode=${mode}`, { method: 'POST' }))
}
