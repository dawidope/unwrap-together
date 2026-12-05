import { useEffect, useState, type JSX } from 'react'
import { roomEvents } from '../../net/events'
import { ElfPortrait } from '../../ui/ElfPortrait'

/** The elf's rope sways about a third of the way; the portrait leans further, so it reads at chip size. */
const ROPE_GAIN = 2.4
/** With the ribbon, the elf leans into its own (left) end as it pulls. */
const PULL_LEAN = -0.8
/** A new lean is only worth a render when it differs by this much. */
const STEP = 0.04
/** No word from the rope for this long: the elf stands straight again. */
const REST_MS = 700

/**
 * The stand-in's portrait, leaning with what the elf is doing right now: the
 * rope's sway, or its pull on the ribbon. It listens to the room itself, so a
 * rope message renders this chip and nothing else.
 */
export function LiveElf(p: { size: number }): JSX.Element {
  const [lean, setLean] = useState(0)

  useEffect(() => {
    let shown = 0
    let rest: ReturnType<typeof setTimeout> | undefined
    const show = (to: number) => {
      const v = Math.max(-1, Math.min(1, to))
      if (Math.abs(v - shown) < STEP && v !== 0) return
      shown = v
      setLean(v)
    }
    const off = roomEvents.on((e) => {
      if (e.t === 'rope') show(e.x * ROPE_GAIN)
      else if (e.t === 'pull' && e.role === 'giver') show(e.amount * PULL_LEAN)
      else return
      clearTimeout(rest)
      rest = setTimeout(() => show(0), REST_MS)
    })
    return () => {
      off()
      clearTimeout(rest)
    }
  }, [])

  return <ElfPortrait size={p.size} lean={lean} />
}
