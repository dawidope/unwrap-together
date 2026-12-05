import type { ServerMsg, Role } from '../../shared/protocol'

export type RoomEvent =
  | Exclude<ServerMsg, { t: 'welcome' } | { t: 'state' }>
  | { t: 'frame'; role: Role; jpeg: Blob }

const listeners = new Set<(e: RoomEvent) => void>()

export const roomEvents = {
  on(fn: (e: RoomEvent) => void): () => void {
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  },
  emit(e: RoomEvent): void {
    for (const fn of [...listeners]) fn(e)
  },
}
