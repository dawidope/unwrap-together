/**
 * Points on the screen that the page and the 3D scene agree on, without either knowing how the
 * other is laid out.
 *
 * `tagAnchor` is the eyelet of the landing page's tag. The page writes where it is on the Stage's
 * canvas (`pages/LandingTwine.tsx`) and the scene hangs the far end of its twine there, behind the
 * tag (`twine/TagTwine.tsx`).
 *
 * - `x`, `y` are shares of the canvas, 0..1 from its top left corner: the eyelet's place divided
 *   by the size of the canvas's own `getBoundingClientRect()`. Shares, not px, so the scene never
 *   has to hold the same idea of the canvas's size as the page at the same moment (during a resize
 *   the two differ for a frame or two).
 * - `visible` false means there is no eyelet to tie to (no tag on this screen, or a layout that has
 *   no twine); `x` and `y` then keep their last values.
 *
 * It is a store, not React state: nothing re-renders when it changes. Read it in the frame loop
 * (`tagAnchor.get()`), or subscribe:
 *
 *   useEffect(() => tagAnchor.subscribe(({ x, y, visible }) => { ... }), [])
 *
 * `subscribe` calls back at once with the current value, then whenever the anchor moves by more
 * than the store's step or shows or hides, and returns the function that unsubscribes. The object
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
  /** For whoever knows where the anchor is: its place now. Listeners hear of it only if it moved or changed. */
  set(x: number, y: number, visible: boolean): void
}

/** An anchor whose listeners are not told of movements smaller than `step`, in the units it is written in. */
export function createAnchor(step = 0.25): AnchorStore {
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
        if (value.visible && Math.abs(x - value.x) < step && Math.abs(y - value.y) < step) return
        value.x = x
        value.y = y
        value.visible = true
      }
      const told = listeners
      for (let i = 0; i < told.length; i++) told[i](value)
    },
  }
}

/** The eyelet of the landing's tag, as shares of the canvas: written by the page, read by the scene's twine. A step is a fiftieth of a pixel on a 4K canvas. */
export const tagAnchor: AnchorStore = createAnchor(5e-6)
