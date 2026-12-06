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
  /**
   * The recipient's reaction clip, as far as the room is told: on its way to the giver, or there.
   * Recording it, deciding about it and deleting it never leave the recipient's device, so `none`
   * is all of those. Left out by a server that does not know of it.
   */
  clip?: ClipState
}

export type ClipState = 'none' | 'sending' | 'sent'

/**
 * WebRTC signalling between the two seats. The room only passes these on, from one seat holder to
 * the other; the call itself (video and voice) goes straight between the two devices. Only when the two
 * cannot reach each other do the picture (a flipbook) and the voice come through the room, as binary
 * messages (below), from one seat to the other, never stored.
 */
export type RtcSignal =
  | { kind: 'offer' | 'answer'; sdp: string }
  | { kind: 'ice'; candidate: RtcCandidate }
  | { kind: 'bye' }

export interface RtcCandidate {
  candidate: string
  sdpMid?: string
  sdpMLineIndex?: number
  usernameFragment?: string
}

/** A point in the box's own space: x, y (up from the floor), z. The box is about 1.3 wide and 1.1 high. */
export type TailPoint = [number, number, number]

export type ClientMsg =
  /**
   * `remembered`: the key is one this device kept from wrapping the gift, not one that came in a link.
   * Such a visit does not take the giver's seat from another tab that holds it (see `giverElsewhere`).
   */
  | { t: 'hello'; clientId: string; giverKey?: string; remembered?: boolean }
  // box, both roles. `p` is where the end of your tail is while you hold it, in the box's own space
  // (the same on every screen); left out when you let go, and by clients that do not know of it.
  | { t: 'pull'; amount: number; p?: TailPoint }
  | { t: 'peel'; tiles: number[] }                 // box, recipient only
  | { t: 'rope'; x: number; y: number }            // pinata, giver only, -1..1
  | { t: 'swing'; hit: boolean; power: number }    // pinata, recipient only, 0..1
  | { t: 'react'; emoji: string }
  | { t: 'revealed' }                              // client finished reveal animation
  | { t: 'rtc'; data: RtcSignal }                  // WebRTC signalling, relayed to the other seat only
  // Recipient only, once the gift is open: the reaction clip is on its way to the giver, or (`none`)
  // the sending failed. That it has arrived (`sent`) is the server's to say, when the upload is stored.
  | { t: 'clip'; state: 'sending' | 'none' }

export type ServerMsg =
  /** `giverElsewhere`: this visit had the giver's key, but another tab holds the giver's seat right now. */
  | { t: 'welcome'; you: Role; state: RoomState; gift: GiftPublic; giverElsewhere?: true }
  | { t: 'state'; state: RoomState }
  | { t: 'pull'; role: Role; amount: number; p?: TailPoint }
  | { t: 'peel'; tiles: number[] }
  | { t: 'rope'; x: number; y: number }
  | { t: 'hit'; damage: number; total: number; crackSeed: number }
  | { t: 'miss' }
  | { t: 'burst'; seed: number }
  | { t: 'react'; role: Role; emoji: string }
  | { t: 'rtc'; data: RtcSignal }                  // from the other seat
  | { t: 'error'; code: 'not_found' | 'bad_message' }

/*
 * Binary WS messages, only while the call cannot go device to device.
 * client→server: a flipbook frame is the raw JPEG (it always starts 0xFF 0xD8); a voice chunk is
 *   [VOICE_MARK, ...G.711 μ-law bytes] (16 kHz mono, 40 ms: 640 bytes).
 * server→client: [first byte, ...bytes as sent, without the mark]; the first byte says what it is and
 *   whose: FRAME_ROLE_BYTE for a picture, VOICE_ROLE_BYTE for a voice chunk.
 */
export const FRAME_ROLE_BYTE = { giver: 0, recipient: 1 } as const
export const VOICE_ROLE_BYTE = { giver: 2, recipient: 3 } as const
/** First byte of a voice chunk from a client: 'V'. A JPEG never starts with it (always 0xFF). */
export const VOICE_MARK = 0x56
/** The relayed voice: samples a second, and samples (= μ-law bytes) in one chunk (40 ms). */
export const VOICE_RATE = 16_000
export const VOICE_CHUNK_SAMPLES = 640

/** What a binary message from the server carries, by its first byte; null for a byte nobody sends. */
export function binaryKind(first: number | undefined): { kind: 'frame' | 'voice'; role: 'giver' | 'recipient' } | null {
  switch (first) {
    case FRAME_ROLE_BYTE.giver: return { kind: 'frame', role: 'giver' }
    case FRAME_ROLE_BYTE.recipient: return { kind: 'frame', role: 'recipient' }
    case VOICE_ROLE_BYTE.giver: return { kind: 'voice', role: 'giver' }
    case VOICE_ROLE_BYTE.recipient: return { kind: 'voice', role: 'recipient' }
    default: return null
  }
}
