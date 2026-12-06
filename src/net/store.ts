import { create } from 'zustand'
import type { GiftPublic, Role, RoomState } from '../../shared/protocol'

export interface RoomStore {
  status: 'connecting' | 'open' | 'closed'
  you: Role
  gift?: GiftPublic
  room?: RoomState
  error?: string
  /** This visit has the giver's key, but another tab holds the giver's seat: ask which side to open. */
  giverElsewhere?: boolean
}

export const useRoom = create<RoomStore>(() => ({ status: 'connecting', you: 'spectator' }))
