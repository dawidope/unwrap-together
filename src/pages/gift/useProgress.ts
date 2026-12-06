import { useCallback, useEffect, useRef, useState } from 'react'
import type { Role, RoomState } from '../../../shared/protocol'
import { getReaction } from '../../lib/api'
import { roomEvents } from '../../net/events'
import { useLive } from './liveStore'
import { watchClip } from './giverClip'
import { createPullNotes } from './pullNotes'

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

/**
 * Keeps the live store's picture of the box: how hard each end of the ribbon
 * is pulled right now, and how many tiles are off. `pulled` and `peeledMore`
 * are for this screen's own hands, which the room does not echo back. Nothing
 * here is page state: a pull or a tear renders the HUD and the gauge only,
 * and a pull only when what they show of it has changed (`createPullNotes`).
 */
export function useBoxProgress(room: RoomState, you: Role) {
  const notes = useRef<ReturnType<typeof createPullNotes>>(null)
  if (notes.current === null) {
    notes.current = createPullNotes((role, value) =>
      useLive.setState((s) => (s.pull[role] === value ? s : { pull: { ...s.pull, [role]: value } })),
    )
  }
  const note = useCallback((role: 'giver' | 'recipient', amount: number) => notes.current!.note(role, amount), [])

  useEffect(() => {
    const held = notes.current!
    const off = roomEvents.on((e) => {
      if (e.t === 'pull' && e.role !== 'spectator') note(e.role, e.amount)
      else if (e.t === 'peel') useLive.setState((s) => ({ peeled: s.peeled + e.tiles.length }))
    })
    return () => {
      off()
      held.stop()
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

/**
 * The recipient's reaction clip, for the giver. It may arrive minutes after
 * the gift has opened (the recipient decides), so this keeps asking for a
 * while; when the room says it has arrived (`sent`), it is asked for at once.
 * `clip` is null until there is one; `gaveUp` once it has asked as often as
 * it will without getting one (until the room says `sent` again).
 */
export function useGiverClip(giftId: string, giverKey: string | undefined, active: boolean, sent = false): { clip: string[] | null; gaveUp: boolean } {
  const [clip, setClip] = useState<string[] | null>(null)
  const [gaveUp, setGaveUp] = useState(false)
  const watch = useRef<ReturnType<typeof watchClip>>(null)

  useEffect(() => {
    if (!active || !giverKey) return
    setGaveUp(false)
    const w = watchClip({ ask: () => getReaction(giftId, giverKey), onClip: setClip, onGiveUp: () => setGaveUp(true) })
    watch.current = w
    return () => {
      w.stop()
      if (watch.current === w) watch.current = null
    }
  }, [giftId, giverKey, active])

  useEffect(() => {
    if (!sent || !watch.current) return
    setGaveUp(false)
    watch.current.nudge()
  }, [sent])

  return { clip, gaveUp }
}
