import { useEffect, useMemo, type JSX } from 'react'
import { Color, DoubleSide, Mesh, MeshStandardMaterial, type BufferGeometry } from 'three'
import { studioAlbedo } from '../theme'
import { bauble, firSprig, fused, looseRibbon, pineCone, placed } from './geometry'

/**
 * What lies on the paper round the gift, as (x, z) on the floor. The gift stands at the origin
 * and turns while it waits, its corners sweeping a circle of radius 0.95; the print of the piñata
 * lands within |x| < 0.6. Everything here lies outside both, low on the floor, in front of the
 * gift to its left and right: on a phone that is under the subject and above the caption strip.
 * The last pieces of each list lie further out, where only a wide screen sees them.
 */
const SPRIGS = [
  { x: -1.05, z: 1.0, yaw: -0.62, length: 0.72, seed: 11 },
  { x: 1.08, z: 0.86, yaw: -2.24, length: 0.6, seed: 23 },
  { x: -1.98, z: -0.12, yaw: -0.9, length: 0.82, seed: 37 },
  { x: 2.0, z: 0.1, yaw: -2.05, length: 0.7, seed: 41 },
]
const CONES = [
  { x: -1.52, z: 1.12, yaw: 0.5, length: 0.23, seed: 5 },
  { x: 0.6, z: 1.44, yaw: 2.3, length: 0.2, seed: 9 },
  { x: 1.66, z: 0.56, yaw: -0.4, length: 0.26, seed: 13 },
]
const BAUBLES = [
  { x: -0.72, z: 1.04, radius: 0.125, lean: 1.0, turn: 0.7, glass: 'red' },
  { x: -0.9, z: 1.42, radius: 0.08, lean: 1.25, turn: 2.6, glass: 'brass' },
  { x: 0.86, z: 1.12, radius: 0.1, lean: 0.9, turn: -0.5, glass: 'bone' },
  { x: 1.5, z: 0.95, radius: 0.07, lean: 1.3, turn: 1.9, glass: 'red' },
  { x: 1.02, z: 1.38, radius: 0.065, lean: 1.1, turn: 0.3, glass: 'red' },
  { x: -1.62, z: 0.62, radius: 0.095, lean: 0.8, turn: -1.2, glass: 'bone' },
  { x: 2.02, z: 0.72, radius: 0.085, lean: 1.2, turn: 2.2, glass: 'brass' },
] as const
/** A loose end of ribbon, off to the right where a wide screen has room for it. */
const RIBBON: readonly (readonly [number, number])[] = [
  [1.22, 1.5],
  [1.5, 1.32],
  [1.78, 1.44],
  [2.06, 1.24],
]

/** The glass of the baubles, as mirror colours: the red of the twine, brass and bone. */
const GLASS = {
  red: new Color('#C7352B'),
  brass: new Color('#C39A4E'),
  bone: new Color('#E9E2D4'),
}

/**
 * The floor dressing: sprigs of fir, pine cones, glass baubles and a loose end of ribbon. Three
 * static meshes, built once. They are plain geometry on the shadow-casting layer, so the studio's
 * ground shadow sets them on the paper; nothing here takes a pointer.
 */
export function Dressing(p: { detail: number }): JSX.Element {
  const meshes = useMemo(() => {
    // The paper under them is spruce green, so the sprigs are the pale, silvery green of a noble
    // fir, lighter than the sheet; needles catch little light each, so lighter still.
    const green = studioAlbedo('#A9C7A4', 1.2, 0.02)
    const bark = studioAlbedo('#6E5138', 1.2, 0.02)
    const wood = studioAlbedo('#7A5638', 1.2, 0.02)
    const woodTip = studioAlbedo('#A98560', 1.2, 0.02)
    const brass = new Color('#B8924A')

    const matte: BufferGeometry[] = []
    for (const s of SPRIGS) matte.push(placed(firSprig({ length: s.length, seed: s.seed, green, bark }), s.x, s.z, s.yaw))
    for (const c of CONES) matte.push(placed(pineCone({ length: c.length, seed: c.seed, wood, tip: woodTip }), c.x, c.z, c.yaw))

    const glass = BAUBLES.map((b) =>
      placed(bauble({ radius: b.radius, lean: b.lean, turn: b.turn, glass: GLASS[b.glass], brass, detail: p.detail }), b.x, b.z, 0),
    )

    const still = (geometry: BufferGeometry, material: MeshStandardMaterial) => {
      const mesh = new Mesh(geometry, material)
      mesh.matrixAutoUpdate = false
      mesh.raycast = () => undefined
      return mesh
    }
    const out = [
      still(fused(matte), new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: DoubleSide })),
      // Silvered glass: it mirrors the softboxes, so each bauble carries the key light as one long highlight.
      still(fused(glass), new MeshStandardMaterial({ vertexColors: true, roughness: 0.13, metalness: 0.88 })),
    ]
    {
      const satin = studioAlbedo('#A8301E', 1.1)
      out.push(
        still(
          looseRibbon({ points: RIBBON, width: 0.1, satin }),
          new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: DoubleSide }),
        ),
      )
    }
    return out
  }, [p.detail])

  useEffect(
    () => () => {
      for (const m of meshes) {
        m.geometry.dispose()
        m.material.dispose()
      }
    },
    [meshes],
  )

  return (
    <>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </>
  )
}
