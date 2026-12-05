/** randomUUID only exists in secure contexts; getRandomValues works on plain-http LAN origins too. */
function newClientId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function clientId(storage: Storage = sessionStorage): string {
  let id = storage.getItem('ut.clientId')
  if (!id) {
    id = newClientId()
    storage.setItem('ut.clientId', id)
  }
  return id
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
