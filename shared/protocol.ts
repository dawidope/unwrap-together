export type Mode = 'box' | 'pinata'
export type LookId = 'bone-cinnabar' | 'kraft-ink' | 'fir-brass' | 'midnight-snow'
export type Role = 'giver' | 'recipient' | 'spectator'
export type Phase = 'lobby' | 'together' | 'open' | 'reveal' | 'opened'

export interface GiftPublic {
  id: string; mode: Mode; look: LookId; from: string; to: string
  message: string; note?: string; photoUrl: string
  status: 'wrapped' | 'opened'; createdAt: string; openedAt?: string; demo?: boolean
}

export interface RoomState {
  giftId: string; mode: Mode; phase: Phase; paused: boolean
  seats: { giver: boolean; recipient: boolean }   // connected?
  ribbon: { giver: number; recipient: number }    // 0..1
  peeled: number[]                                 // tile ids, box mode
  pinata: { damage: number; hits: number; hp: number; burstSeed: number }
  bot: boolean                                     // demo elf holds the giver seat
}

export type ClientMsg =
  | { t: 'hello'; clientId: string; giverKey?: string }
  | { t: 'pull'; amount: number }                  // box, both roles
  | { t: 'peel'; tiles: number[] }                 // box, recipient only
  | { t: 'rope'; x: number; y: number }            // pinata, giver only, -1..1
  | { t: 'swing'; hit: boolean; power: number }    // pinata, recipient only, 0..1
  | { t: 'react'; emoji: string }
  | { t: 'revealed' }                              // client finished reveal animation

export type ServerMsg =
  | { t: 'welcome'; you: Role; state: RoomState; gift: GiftPublic }
  | { t: 'state'; state: RoomState }
  | { t: 'pull'; role: Role; amount: number }
  | { t: 'peel'; tiles: number[] }
  | { t: 'rope'; x: number; y: number }
  | { t: 'hit'; damage: number; total: number; crackSeed: number }
  | { t: 'miss' }
  | { t: 'burst'; seed: number }
  | { t: 'react'; role: Role; emoji: string }
  | { t: 'error'; code: 'not_found' | 'bad_message' }

// Binary WS frames: client→server = raw JPEG bytes; server→client = [roleByte, ...jpeg], roleByte 0=giver 1=recipient.
export const FRAME_ROLE_BYTE = { giver: 0, recipient: 1 } as const
