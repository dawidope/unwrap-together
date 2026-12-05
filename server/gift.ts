import type { GiftPublic, LookId, Mode } from '../shared/protocol.ts'

export interface GiftRecord {
  id: string; mode: Mode; look: LookId; from: string; to: string; message: string; note?: string
  giverKeyHash: string; createdAt: string; status: 'wrapped' | 'opened'; openedAt?: string; demo?: boolean
}

export function toPublic(g: GiftRecord): GiftPublic {
  const pub: GiftPublic = {
    id: g.id, mode: g.mode, look: g.look, from: g.from, to: g.to, message: g.message,
    photoUrl: `/api/photos/${g.id}`, status: g.status, createdAt: g.createdAt,
  }
  if (g.note !== undefined) pub.note = g.note
  if (g.openedAt !== undefined) pub.openedAt = g.openedAt
  if (g.demo !== undefined) pub.demo = g.demo
  return pub
}
