import { getStore } from '@netlify/blobs'
import type { GiftRecord } from './gift.ts'
import type { RoomSnapshot } from './room.ts'

export interface Store {
  putGift(g: GiftRecord): Promise<void>
  getGift(id: string): Promise<GiftRecord | null>
  markOpened(id: string, at: string): Promise<void>
  putPhoto(id: string, bytes: ArrayBuffer, type: string): Promise<void>
  getPhoto(id: string): Promise<{ bytes: ArrayBuffer; type: string } | null>
  putSnapshot(id: string, s: RoomSnapshot): Promise<void>
  getSnapshot(id: string): Promise<RoomSnapshot | null>
  putReaction(id: string, frames: string[]): Promise<boolean> // false if one already exists
  getReaction(id: string): Promise<string[] | null>
  /** Whether a reaction is stored, without reading it. */
  hasReaction(id: string): Promise<boolean>
  ping(): Promise<boolean>
}

export class MemoryStore implements Store {
  private gifts = new Map<string, GiftRecord>()
  private photos = new Map<string, { bytes: ArrayBuffer; type: string }>()
  private snaps = new Map<string, RoomSnapshot>()
  private reactions = new Map<string, string[]>()

  async putGift(g: GiftRecord) { this.gifts.set(g.id, structuredClone(g)) }
  async getGift(id: string) {
    const g = this.gifts.get(id)
    return g ? structuredClone(g) : null
  }
  async markOpened(id: string, at: string) {
    const g = this.gifts.get(id)
    if (g) { g.status = 'opened'; g.openedAt = at }
  }
  async putPhoto(id: string, bytes: ArrayBuffer, type: string) { this.photos.set(id, { bytes: bytes.slice(0), type }) }
  async getPhoto(id: string) { return this.photos.get(id) ?? null }
  async putSnapshot(id: string, s: RoomSnapshot) { this.snaps.set(id, structuredClone(s)) }
  async getSnapshot(id: string) {
    const s = this.snaps.get(id)
    return s ? structuredClone(s) : null
  }
  async putReaction(id: string, frames: string[]) {
    if (this.reactions.has(id)) return false
    this.reactions.set(id, [...frames])
    return true
  }
  async getReaction(id: string) { return this.reactions.get(id) ?? null }
  async hasReaction(id: string) { return this.reactions.has(id) }
  async ping() { return true }
}

export class BlobsStore implements Store {
  private gifts = getStore({ name: 'gifts', consistency: 'strong' })
  private photos = getStore({ name: 'photos', consistency: 'strong' })
  private rooms = getStore({ name: 'rooms', consistency: 'strong' })
  private reactions = getStore({ name: 'reactions', consistency: 'strong' })

  async putGift(g: GiftRecord) { await this.gifts.setJSON(g.id, g) }
  async getGift(id: string) {
    return ((await this.gifts.get(id, { type: 'json' })) as GiftRecord | null) ?? null
  }
  async markOpened(id: string, at: string) {
    const g = await this.getGift(id)
    if (!g) return
    await this.putGift({ ...g, status: 'opened', openedAt: at })
  }
  async putPhoto(id: string, bytes: ArrayBuffer, type: string) {
    await this.photos.set(id, bytes, { metadata: { type } })
  }
  async getPhoto(id: string) {
    const r = await this.photos.getWithMetadata(id, { type: 'arrayBuffer' })
    if (!r) return null
    return { bytes: r.data, type: typeof r.metadata.type === 'string' ? r.metadata.type : 'image/jpeg' }
  }
  async putSnapshot(id: string, s: RoomSnapshot) { await this.rooms.setJSON(id, s) }
  async getSnapshot(id: string) {
    return ((await this.rooms.get(id, { type: 'json' })) as RoomSnapshot | null) ?? null
  }
  async putReaction(id: string, frames: string[]) {
    // check-then-set: not atomic, a concurrent double-post could overwrite
    if ((await this.reactions.get(id)) !== null) return false
    await this.reactions.setJSON(id, frames)
    return true
  }
  async getReaction(id: string) {
    return ((await this.reactions.get(id, { type: 'json' })) as string[] | null) ?? null
  }
  async hasReaction(id: string) {
    return (await this.reactions.getMetadata(id)) !== null
  }
  async ping() {
    const v = String(Date.now())
    await this.gifts.set('health/ping', v)
    return (await this.gifts.get('health/ping', { type: 'text' })) === v
  }
}
