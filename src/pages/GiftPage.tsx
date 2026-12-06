import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { clientId, giverKeyFor, rememberGiverKey, resolveSeat } from '../net/identity'
import { useRoom } from '../net/store'
import { GiftLive } from './gift/GiftLive'
import { GiverElsewhere } from './gift/GiverElsewhere'
import { CallDebug } from './gift/CallDebug'
import { callDebugOn } from '../camera/debug'
import { useGiftRoom } from './gift/useGiftRoom'
import NotFound from './NotFound'

/**
 * `/g/:id`: one gift, one room. `?k=` is the giver's key; without it you are the recipient, unless
 * this device remembers the key from wrapping the gift. `?as=recipient` sets that memory aside, so
 * a giver can open the recipient's side in a second tab; that side speaks with a client id of its own,
 * so it can never take the giver's seat (see `resolveSeat`). `?demo=1` is how `/demo` walks a visitor
 * in: on a demo gift it adds the banner that hands the elf's end to a phone.
 */
export default function GiftPage() {
  const { id = '' } = useParams()
  const [search] = useSearchParams()
  // A new gift is a new visit: nothing of the last room carries over.
  return <GiftVisit key={id} id={id} urlKey={search.get('k')} asRecipient={search.get('as') === 'recipient'} demo={search.get('demo') === '1'} />
}

function GiftVisit({ id, urlKey, asRecipient, demo }: { id: string; urlKey: string | null; asRecipient: boolean; demo: boolean }) {
  const seat = useMemo(() => {
    const { giverKey, clientIdVariant } = resolveSeat({ urlKey, remembered: giverKeyFor(id, null) ?? null, asRecipient })
    return { giverKey, clientId: clientId(sessionStorage, clientIdVariant) }
  }, [id, urlKey, asRecipient])
  const { giverKey } = seat
  // A key this device only remembers (none in the link) gives way to a tab that already holds the
  // giver's seat. Decided once per visit: the key leaving the address bar must not redial the room.
  const [remembered, setRemembered] = useState(() => !urlKey && !asRecipient && giverKey !== undefined)
  const line = useGiftRoom(id, giverKey, seat.clientId, remembered && !asRecipient)
  const { status, you, gift, room, error, giverElsewhere } = useRoom()
  // The store is shared: until our own welcome is in, what it holds may be the last gift's.
  const here = gift?.id === id && room?.giftId === id
  const navigate = useNavigate()

  // The key came by link and the room took it: keep it, so this device stays the giver. Once it is
  // kept, it comes out of the address bar, so sharing or copying this page never hands it on. The
  // seat stays as it is: the remembered key is the same key and the client id is the tab's, so the
  // room line is not redialled.
  useEffect(() => {
    if (!here || you !== 'giver' || !urlKey) return
    let kept = false
    try {
      rememberGiverKey(id, urlKey)
      kept = giverKeyFor(id, null) === urlKey
    } catch {
      // Storage is blocked: the link in the address bar is this device's only copy of the key.
    }
    if (!kept) return
    const params = new URLSearchParams(window.location.search)
    params.delete('k')
    const search = params.toString()
    navigate({ pathname: `/g/${id}`, search: search ? `?${search}` : '', hash: window.location.hash }, { replace: true })
  }, [here, you, urlKey, id, navigate])

  if (error === 'not_found') return <NotFound />
  if (!here || !gift || !room) {
    return (
      <main className="ut ut-gift ut-gift-wait" aria-busy="true">
        <p role="status">{status === 'closed' ? 'Reconnecting…' : 'Finding your gift…'}</p>
      </main>
    )
  }
  if (giverElsewhere && you === 'spectator') {
    return (
      <GiverElsewhere
        to={gift.to}
        onRecipient={() => navigate({ pathname: `/g/${id}`, search: '?as=recipient' }, { replace: true })}
        onGiver={() => setRemembered(false)}
      />
    )
  }
  return (
    <>
      <GiftLive line={line} giverKey={giverKey} you={you} gift={gift} room={room} online={status === 'open'} demoRun={demo} />
      {callDebugOn() && <CallDebug />}
    </>
  )
}
