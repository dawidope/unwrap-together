import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ClientMsg } from '../../../shared/protocol'
import { holdSignals } from '../../camera/signals'
import { connectRoom, type RoomConnection } from '../../net/socket'
import { useRoom } from '../../net/store'

/** What the page may say to the room. Safe to call at any time; words said while offline are dropped. */
export type RoomLine = Pick<RoomConnection, 'send' | 'sendFrame' | 'sendVoice' | 'buffered'>

/** The store outlives pages: every visit starts from nothing, not from the last gift. */
const EMPTY = { status: 'connecting', you: 'spectator', gift: undefined, room: undefined, error: undefined, giverElsewhere: undefined } as const

/**
 * Joins the gift's room for as long as the page is up and leaves it on the way
 * out. The returned line is the same object for the whole visit, so anything
 * may hold on to it (the camera does).
 */
export function useGiftRoom(giftId: string, giverKey: string | undefined, clientId?: string, remembered = false): RoomLine {
  const conn = useRef<RoomConnection | null>(null)
  // Before the first paint, so the last gift's room (or its error) is never shown for this one.
  useLayoutEffect(() => {
    useRoom.setState(EMPTY)
  }, [giftId])

  // Counts the times the page came back from the browser's back/forward cache.
  const [returns, setReturns] = useState(0)

  useEffect(() => {
    useRoom.setState(EMPTY)
    // From the first word of the room, keep what the other side says to the call until the call listens.
    const release = holdSignals()
    const c = connectRoom({ giftId, giverKey, clientId, remembered })
    conn.current = c
    // A page put aside (back, a link, the app switcher on some phones) may be kept whole, socket and
    // all, and the room would go on thinking we are here. Leave when hidden for good; rejoin if shown again.
    const leave = () => c.close()
    const back = (e: PageTransitionEvent) => e.persisted && setReturns((n) => n + 1)
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', back)
    return () => {
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', back)
      c.close()
      release()
      if (conn.current === c) conn.current = null
    }
  }, [giftId, giverKey, clientId, remembered, returns])

  return useMemo<RoomLine>(
    () => ({
      send: (m: ClientMsg) => conn.current?.send(m),
      sendFrame: (b: ArrayBuffer) => conn.current?.sendFrame(b),
      sendVoice: (b: ArrayBuffer) => conn.current?.sendVoice(b),
      buffered: () => conn.current?.buffered() ?? 0,
    }),
    [],
  )
}
