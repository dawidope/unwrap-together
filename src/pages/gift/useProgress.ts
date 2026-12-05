import { useCallback, useEffect, useRef, useState } from 'react'
import type { Role, RoomState } from '../../../shared/protocol'
import { TILE_COUNT } from '../../../shared/rules'
import { getReaction } from '../../lib/api'
import { roomEvents } from '../../net/events'

/** How broken the star is: the room's count when we joined, then every hit as it lands. */
export function usePinataProgress(room: RoomState): { damage: number; hits: number; hp: number } {
  const [now, setNow] = useState({ damage: room.pinata.damage, hits: room.pinata.hits })

  // A fresh state from the room (a rejoin, a new phase) can only know more than we do.
  useEffect(() => {
    setNow((n) => ({ damage: Math.max(n.damage, room.pinata.damage), hits: Math.max(n.hits, room.pinata.hits) }))
  }, [room.pinata.damage, room.pinata.hits])

  useEffect(
    () =>
      roomEvents.on((e) => {
        if (e.t === 'hit') setNow((n) => ({ damage: Math.max(n.damage, e.total), hits: n.hits + 1 }))
      }),
    [],
  )

  return { ...now, hp: room.pinata.hp }
}

/** A pull that has not been repeated for this long has been let go. */
const PULL_STALE_MS = 450

/**
 * The box as the HUD sees it: how hard each end of the ribbon is pulled right
 * now, and how much of the paper is off. `pulled` and `peeledMore` are for
 * this screen's own hands, which the room does not echo back.
 */
export function useBoxProgress(room: RoomState, you: Role) {
  const [pull, setPull] = useState({ giver: room.ribbon.giver, recipient: room.ribbon.recipient })
  const [peeled, setPeeled] = useState(room.peeled.length)
  const timers = useRef<{ giver?: ReturnType<typeof setTimeout>; recipient?: ReturnType<typeof setTimeout> }>({})

  const note = useCallback((role: 'giver' | 'recipient', amount: number) => {
    setPull((p) => (p[role] === amount ? p : { ...p, [role]: amount }))
    clearTimeout(timers.current[role])
    if (amount > 0) {
      timers.current[role] = setTimeout(() => setPull((p) => ({ ...p, [role]: 0 })), PULL_STALE_MS)
    }
  }, [])

  useEffect(() => {
    const held = timers.current
    const off = roomEvents.on((e) => {
      if (e.t === 'pull' && e.role !== 'spectator') note(e.role, e.amount)
      else if (e.t === 'peel') setPeeled((n) => n + e.tiles.length)
    })
    return () => {
      off()
      clearTimeout(held.giver)
      clearTimeout(held.recipient)
    }
  }, [note])

  useEffect(() => {
    setPeeled((n) => Math.max(n, room.peeled.length))
  }, [room.peeled.length])

  const pulled = useCallback((amount: number) => you !== 'spectator' && note(you, amount), [you, note])
  const peeledMore = useCallback((tiles: number[]) => setPeeled((n) => n + tiles.length), [])

  return { pull, peeled: Math.min(1, peeled / TILE_COUNT), pulled, peeledMore }
}

const CLIP_EVERY_MS = 5000
const CLIP_TRIES = 40

/**
 * The recipient's reaction clip, for the giver. It may arrive minutes after
 * the gift has opened (the recipient decides), so this keeps asking for a
 * while. Null until there is one.
 */
export function useGiverClip(giftId: string, giverKey: string | undefined, active: boolean): string[] | null {
  const [clip, setClip] = useState<string[] | null>(null)

  useEffect(() => {
    if (!active || !giverKey) return
    let live = true
    let tries = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = async () => {
      tries++
      try {
        const frames = await getReaction(giftId, giverKey)
        if (!live) return
        if (frames && frames.length > 0) return setClip(frames)
      } catch {
        // Not ours to see, or the network blinked: asking again will not hurt.
      }
      if (live && tries < CLIP_TRIES) timer = setTimeout(() => void ask(), CLIP_EVERY_MS)
    }
    void ask()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [giftId, giverKey, active])

  return clip
}
