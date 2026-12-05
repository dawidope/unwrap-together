/**
 * What the page does when it breaks: a lazy chunk that is gone after a redeploy is fetched again by
 * reloading once; anything else, a WebGL context that cannot be made included, is said plainly.
 */

const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError|Loading chunk \S+ failed/i

const text = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e))

/** A piece of the app that is not on the server any more: the site was deployed again while this page was open. */
export function isChunkError(e: unknown): boolean {
  return CHUNK_ERROR.test(text(e))
}

/** The browser would not give the page a WebGL context (switched off, blocklisted, or out of contexts). */
export function isWebGLError(e: unknown): boolean {
  return /WebGL/i.test(text(e))
}

const RELOADED_KEY = 'ut.reloadedAt'
/** A second stale chunk this soon after the reload is not going to be cured by another one. */
const RELOAD_AGAIN_MS = 60_000

/**
 * Reloads the page, unless it already did so in the last minute (then the error is real and should be
 * shown, not looped on). True if it is reloading.
 */
export function reloadOnce(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined,
  now: number = Date.now(),
  reload: () => void = () => location.reload(),
): boolean {
  try {
    if (!storage) return false
    const last = Number(storage.getItem(RELOADED_KEY))
    if (last && now - last < RELOAD_AGAIN_MS) return false
    storage.setItem(RELOADED_KEY, String(now))
  } catch {
    return false // without storage there is no way to know it is not the second time
  }
  reload()
  return true
}
