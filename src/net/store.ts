import { create } from 'zustand'
import type { GiftPublic, Role, RoomState } from '../../shared/protocol'

export interface RoomStore {
  status: 'connecting' | 'open' | 'closed'
  you: Role
  gift?: GiftPublic
  room?: RoomState
  error?: string
}

export const useRoom = create<RoomStore>(() => ({ status: 'connecting', you: 'spectator' }))
