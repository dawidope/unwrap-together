/**
 * Where the bow of the landing's gift is on screen, so the twine can end on it.
 *
 * The 3D scene publishes it from `src/scene/anchors.ts` as `bowAnchor`: `{ x, y, visible }` in CSS
 * pixels relative to the canvas, updated every frame, either as a zustand store (`getState` and
 * `subscribe`) or as a plain subscribable (`get` and `subscribe`). Until that module is in the
 * build, the twine ends where the bow is drawn in the hero's composition.
 */
export interface BowPoint { x: number; y: number; visible: boolean }

interface Source {
  get(): BowPoint | undefined
  subscribe(fn: () => void): () => void
}

type Published = {
  getState?: () => unknown
  get?: () => unknown
  subscribe?: (fn: () => void) => unknown
}

const found = import.meta.glob('../scene/anchors.ts', { eager: true }) as Record<string, { bowAnchor?: Published }>
const published = Object.values(found)[0]?.bowAnchor

const point = (v: unknown): BowPoint | undefined => {
  const p = v as Partial<BowPoint> | undefined
  return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x as number, y: p.y as number, visible: p.visible !== false } : undefined
}

export const bowSource: Source | undefined = published && typeof published.subscribe === 'function'
  ? {
      get: () => point(published.getState ? published.getState() : published.get?.()),
      subscribe: (fn) => {
        const off = published.subscribe!(fn)
        return typeof off === 'function' ? (off as () => void) : () => undefined
      },
    }
  : undefined

/** The bow in the hero's composition, as fractions of the canvas, for when the scene does not say. */
export const BOW_FALLBACK = { x: 0.5, y: 0.32 } as const
