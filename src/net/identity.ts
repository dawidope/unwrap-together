export function clientId(storage: Storage = sessionStorage): string {
  let id = storage.getItem('ut.clientId')
  if (!id) {
    id = crypto.randomUUID()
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
