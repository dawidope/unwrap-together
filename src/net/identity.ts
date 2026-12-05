/** randomUUID only exists in secure contexts; getRandomValues works on plain-http LAN origins too. */
function newClientId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Which of this tab's two identities speaks. `recipient` is for a giver's device opening the
 * recipient's side (`?as=recipient`): the room moves a client that turns up in the other seat,
 * so that side must not share an id with the giver's, even in a duplicated tab.
 */
export type ClientIdVariant = 'main' | 'recipient'

export function clientId(storage: Storage = sessionStorage, variant: ClientIdVariant = 'main'): string {
  const key = variant === 'main' ? 'ut.clientId' : 'ut.clientId.recipient'
  let id = storage.getItem(key)
  if (!id) {
    id = newClientId()
    storage.setItem(key, id)
  }
  return id
}

/**
 * Who this visit to a gift is: the giver's key to present (from the link, else the one this device
 * remembers), or none with `?as=recipient`, which never yields a giver key and speaks with the
 * tab's second identity.
 */
export function resolveSeat(o: {
  urlKey: string | null
  remembered: string | null
  asRecipient: boolean
}): { giverKey: string | undefined; clientIdVariant: ClientIdVariant } {
  if (o.asRecipient) return { giverKey: undefined, clientIdVariant: 'recipient' }
  return { giverKey: o.urlKey ?? o.remembered ?? undefined, clientIdVariant: 'main' }
}

export function rememberGiverKey(giftId: string, key: string, storage: Storage = localStorage): void {
  storage.setItem(`ut.giverKey.${giftId}`, key)
}

export function giverKeyFor(
  giftId: string,
  urlKey: string | null,
  storage: Storage = localStorage,
): string | undefined {
  return urlKey ?? storage.getItem(`ut.giverKey.${giftId}`) ?? undefined
}
