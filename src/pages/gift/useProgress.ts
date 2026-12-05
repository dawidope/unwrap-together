import { useCallback, useEffect, useRef, useState } from 'react'
import type { Role, RoomState } from '../../../shared/protocol'
import { getReaction } from '../../lib/api'
import { roomEvents } from '../../net/events'
import { useLive } from './liveStore'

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
 * Keeps the live store's picture of the box: how hard each end of the ribbon
 * is pulled right now, and how many tiles are off. `pulled` and `peeledMore`
 * are for this screen's own hands, which the room does not echo back. Nothing
 * here is page state: a pull or a tear renders the HUD and the gauge only.
 */
export function useBoxProgress(room: RoomState, you: Role) {
  const timers = useRef<{ giver?: ReturnType<typeof setTimeout>; recipient?: ReturnType<typeof setTimeout> }>({})

  const note = useCallback((role: 'giver' | 'recipient', amount: number) => {
    const set = (value: number) =>
      useLive.setState((s) => (s.pull[role] === value ? s : { pull: { ...s.pull, [role]: value } }))
    set(amount)
    clearTimeout(timers.current[role])
    if (amount > 0) timers.current[role] = setTimeout(() => set(0), PULL_STALE_MS)
  }, [])

  useEffect(() => {
    const held = timers.current
    const off = roomEvents.on((e) => {
      if (e.t === 'pull' && e.role !== 'spectator') note(e.role, e.amount)
      else if (e.t === 'peel') useLive.setState((s) => ({ peeled: s.peeled + e.tiles.length }))
    })
    return () => {
      off()
      clearTimeout(held.giver)
      clearTimeout(held.recipient)
    }
  }, [note])

  // A fresh state from the room (a rejoin, a new phase) can only know more than we do.
  useEffect(() => {
    useLive.setState((s) => ({ peeled: Math.max(s.peeled, room.peeled.length) }))
  }, [room.peeled.length])

  const pulled = useCallback((amount: number) => you !== 'spectator' && note(you, amount), [you, note])
  const peeledMore = useCallback((tiles: number[]) => useLive.setState((s) => ({ peeled: s.peeled + tiles.length })), [])

  return { pulled, peeledMore }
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
