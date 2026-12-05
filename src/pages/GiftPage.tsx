import { useEffect, useMemo } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { clientId, giverKeyFor, rememberGiverKey, resolveSeat } from '../net/identity'
import { useRoom } from '../net/store'
import { GiftLive } from './gift/GiftLive'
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
  const line = useGiftRoom(id, giverKey, seat.clientId)
  const { status, you, gift, room, error } = useRoom()
  // The store is shared: until our own welcome is in, what it holds may be the last gift's.
  const here = gift?.id === id && room?.giftId === id

  // The key came by link and the room took it: keep it, so this device stays the giver.
  useEffect(() => {
    if (here && you === 'giver' && urlKey) rememberGiverKey(id, urlKey)
  }, [here, you, urlKey, id])

  if (error === 'not_found') return <NotFound />
  if (!here || !gift || !room) {
    return (
      <main className="ut ut-gift ut-gift-wait" aria-busy="true">
        <p className="ut-mono" role="status">{status === 'closed' ? 'Reconnecting…' : 'Finding your gift…'}</p>
      </main>
    )
  }
  return <GiftLive line={line} giverKey={giverKey} you={you} gift={gift} room={room} online={status === 'open'} demoRun={demo} />
}
