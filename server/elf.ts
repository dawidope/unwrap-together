import type { ClientMsg, Mode, RoomState } from '../shared/protocol.ts'

const ROPE_X = { amp: 0.35, periodMs: 3200 }
const ROPE_Y = { amp: 0.15, periodMs: 2100 }
const ENGAGE_VALUE = 0.4
const ENGAGE_MS = 350
const ELF_PULL = 0.95

/** Demo giver: sways the piñata rope, or helps pull the ribbon once the recipient does. */
export class ElfBot {
  private engagedSince: number | null = null
  private pulling = false

  private mode: Mode
  private now: () => number

  constructor(mode: Mode, now: () => number) {
    this.mode = mode
    this.now = now
  }

  step(state: RoomState): ClientMsg[] {
    const t = this.now()
    if (this.mode === 'pinata') {
      if (state.phase !== 'open') return []
      return [{
        t: 'rope',
        x: ROPE_X.amp * Math.sin((2 * Math.PI * t) / ROPE_X.periodMs),
        y: ROPE_Y.amp * Math.sin((2 * Math.PI * t) / ROPE_Y.periodMs),
      }]
    }
    if (state.phase !== 'together') {
      this.engagedSince = null
      this.pulling = false
      return []
    }
    const value = state.ribbon.recipient
    if (value >= ENGAGE_VALUE) {
      this.engagedSince ??= t
      if (t - this.engagedSince >= ENGAGE_MS) {
        this.pulling = true
        return [{ t: 'pull', amount: ELF_PULL }]
      }
      return this.pulling ? [{ t: 'pull', amount: ELF_PULL }] : []
    }
    this.engagedSince = null
    if (value === 0 && this.pulling) {
      this.pulling = false
      return [{ t: 'pull', amount: 0 }]
    }
    return this.pulling ? [{ t: 'pull', amount: ELF_PULL }] : []
  }
}
