/**
 * Points of the 3D scene that the page hangs things on, as positions on the screen.
 *
 * `bowAnchor` is the knot of the bow on the wrapped box: the place the UI's twine is tied to. The
 * box writes it every frame (see `box/BowAnchor.tsx`), on the landing page and on the gift page
 * alike, so the page never has to know where the camera is.
 *
 * - `x`, `y` are CSS px from the top left corner of the Stage's canvas (not of the page: add the
 *   canvas's own `getBoundingClientRect()` if the canvas does not fill what you draw in).
 * - `visible` is true while there is a tied bow on the screen. It is false before the first frame,
 *   once the ribbon has been pulled off, on the piñata, and when no box is mounted; `x` and `y`
 *   then keep their last values.
 *
 * `tagAnchor` runs the other way: the page writes where the eyelet of its tag is, in the same
 * units (CSS px from the top left of the Stage's canvas), and the scene hangs the far end of its
 * twine there, behind the tag (see `twine/TagTwine.tsx`). `visible` false means there is no eyelet
 * to tie to (no tag on this screen, or a layout that has no twine).
 *
 * It is a store, not React state: nothing re-renders when it changes. Read it in an animation
 * frame, or subscribe and write the numbers straight into the DOM:
 *
 *   useEffect(() => bowAnchor.subscribe(({ x, y, visible }) => {
 *     path.setAttribute('d', twineTo(x, y))
 *     path.style.opacity = visible ? '1' : '0'
 *   }), [])
 *
 * `subscribe` calls back at once with the current value, then whenever the anchor moves by a
 * quarter of a pixel or shows or hides, and returns the function that unsubscribes. The object
 * handed to listeners is always the same one; copy what you keep.
 */
export interface ScreenAnchor {
  x: number
  y: number
  visible: boolean
}

export interface AnchorStore {
  /** The current value. The same object every time. */
  get(): Readonly<ScreenAnchor>
  subscribe(listener: (anchor: Readonly<ScreenAnchor>) => void): () => void
  /** For the scene: where the anchor is now. Listeners hear of it only if it moved or changed. */
  set(x: number, y: number, visible: boolean): void
}

/** Movements smaller than this, in CSS px, are not worth telling anybody about. */
const STEP = 0.25

export function createAnchor(): AnchorStore {
  const value: ScreenAnchor = { x: 0, y: 0, visible: false }
  // A new array on every change of who listens, so telling them is a plain loop: nothing is
  // allocated per frame, and a listener may unsubscribe while being told.
  let listeners: readonly ((anchor: Readonly<ScreenAnchor>) => void)[] = []
  return {
    get: () => value,
    subscribe(listener) {
      listeners = [...listeners, listener]
      listener(value)
      return () => {
        listeners = listeners.filter((l) => l !== listener)
      }
    },
    set(x, y, visible) {
      if (!visible) {
        // A hidden anchor stays where it was last seen.
        if (!value.visible) return
        value.visible = false
      } else {
        if (value.visible && Math.abs(x - value.x) < STEP && Math.abs(y - value.y) < STEP) return
        value.x = x
        value.y = y
        value.visible = true
      }
      const told = listeners
      for (let i = 0; i < told.length; i++) told[i](value)
    },
  }
}

/** The knot of the bow on the wrapped box, on the screen. */
export const bowAnchor: AnchorStore = createAnchor()

/** The eyelet of the page's tag, on the screen: written by the page, read by the scene's twine. */
export const tagAnchor: AnchorStore = createAnchor()
