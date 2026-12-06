import { GIVER_TAIL_REST } from '../shared/boxRig.ts'
import type { ClientMsg, Mode, RoomState, TailPoint } from '../shared/protocol.ts'

const ROPE_X = { amp: 0.35, periodMs: 3200 }
const ROPE_Y = { amp: 0.15, periodMs: 2100 }
const ENGAGE_VALUE = 0.4
const ENGAGE_MS = 350
const ELF_PULL = 0.95
/**
 * The elf's hand on the ribbon, in the box's own space: from where the giver's
 * tail hangs (the left one, over the box's -x face) out and down in front of
 * that face, to where a person who pulled that hard would have it.
 */
const HAND = { from: GIVER_TAIL_REST, to: [-1.25, 0.3, 0.66], outMs: 900 }

/** Demo giver: sways the piñata rope, or helps pull the ribbon once the recipient does. */
export class ElfBot {
  private engagedSince: number | null = null
  private pulling = false
  private pullingSince = 0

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
      if (t - this.engagedSince >= ENGAGE_MS) return [this.pull(t)]
      return this.pulling ? [this.pull(t)] : []
    }
    this.engagedSince = null
    if (value === 0 && this.pulling) {
      this.pulling = false
      return [{ t: 'pull', amount: 0 }]
    }
    return this.pulling ? [this.pull(t)] : []
  }

  /** The elf's pull, with where its hand has the ribbon by now. */
  private pull(t: number): ClientMsg {
    if (!this.pulling) {
      this.pulling = true
      this.pullingSince = t
    }
    return { t: 'pull', amount: ELF_PULL, p: this.hand(t - this.pullingSince) }
  }

  /**
   * It takes the end where it hangs and draws it out in one easy motion,
   * dipping a little on the way as a hand does, then holds it, never quite
   * still: it leans into the pull and gives, slowly, and trembles a little.
   */
  private hand(ms: number): TailPoint {
    const u = Math.min(1, ms / HAND.outMs)
    const out = u * u * (3 - 2 * u)
    const held = Math.min(1, ms / 1500)
    const lean = 0.022 * held * Math.sin(ms / 430) + 0.008 * held * Math.sin(ms / 173 + 1)
    const sway = 0.014 * held * Math.sin(ms / 610 + 2)
    const reach = out + lean
    const at = (k: number) => HAND.from[k] + (HAND.to[k] - HAND.from[k]) * reach
    return [
      round(at(0) + sway * 0.55),
      round(at(1) - 0.05 * Math.sin(Math.PI * out)),
      round(at(2) + sway),
    ]
  }
}

/** To the millimetre: enough for a picture, and short on the wire. */
const round = (v: number) => Math.round(v * 1000) / 1000
