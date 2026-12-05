/**
 * "Wrap a gift" always opens an empty form. Without this, /new would show the
 * share screen of the gift wrapped last in this tab (Create keeps it for reloads).
 */
export function startFresh(): void {
  try {
    sessionStorage.removeItem('ut.lastCreated')
  } catch {
    /* private mode: nothing was kept */
  }
}
