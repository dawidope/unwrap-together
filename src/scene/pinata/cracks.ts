import { CanvasTexture, LinearFilter, NoColorSpace } from 'three'
import { hashString, mulberry32 } from '../../../shared/rng'

/**
 * Cracks live on a flat map of the star's front half: the direction from the
 * centre of the star, projected stereographically onto the unit disc (the
 * point facing the camera is the middle, the rim is the silhouette). The
 * projection keeps angles, so a crack drawn on the map keeps its shape on the
 * ball. The back half mirrors the front.
 */
export interface Crack {
  /** The hole where the stick landed: a closed polygon, flat [x0, y0, x1, y1, ...]. */
  hole: number[]
  /** Jagged lines running out of the hole, each a flat polyline. */
  branches: number[][]
}

/** How far from the middle of the map a hit can land (0.42 is about 45 degrees off the camera axis). */
const REACH = 0.5

/**
 * Where on the map the blow with this seed lands. The first numbers the seed
 * gives, so the crack, the flash and the torn paper all start at one place.
 */
export function crackOrigin(seed: number): [number, number] {
  const rnd = mulberry32(seed)
  const at = rnd() * Math.PI * 2
  const away = Math.sqrt(rnd()) * REACH
  return [Math.cos(at) * away, Math.sin(at) * away]
}

/** The point of the unit ball, in the star's own axes, that a point of the map stands for (front half). */
export function mapToBall(x: number, y: number): [number, number, number] {
  const rr = x * x + y * y
  return [(2 * x) / (1 + rr), (2 * y) / (1 + rr), (1 - rr) / (1 + rr)]
}

/**
 * The crack one hit leaves. The same seed gives the same crack on every
 * screen. `wear` is how broken the star is once this blow has landed
 * (total damage over `PINATA_HP`, 0..1): a fresh shell takes fine, short,
 * many-branched cracks, a tired one splits wide and far.
 */
export function crackPaths(seed: number, damage: number, wear = 1): Crack {
  const rnd = mulberry32(seed)
  const w = Math.min(1, Math.max(0, wear))
  // The area a crack takes goes with its damage, so thirty light taps tear no more of the shell than ten hard blows.
  const size = (0.34 + 0.23 * Math.min(3, Math.max(1, damage))) * (0.5 + 0.55 * w)
  // Fine cracks branch more often.
  const spurs = 0.5 - 0.2 * w

  const at = rnd() * Math.PI * 2
  const away = Math.sqrt(rnd()) * REACH
  const ox = Math.cos(at) * away
  const oy = Math.sin(at) * away

  const corners = 4 + Math.floor(rnd() * 2)
  const turn = rnd() * Math.PI * 2
  const hole: number[] = []
  const branches: number[][] = []

  for (let i = 0; i < corners; i++) {
    let heading = turn + ((i + (rnd() - 0.5) * 0.5) / corners) * Math.PI * 2
    const r = (0.022 + rnd() * 0.026) * size
    let x = ox + Math.cos(heading) * r
    let y = oy + Math.sin(heading) * r
    hole.push(x, y)

    const line = [x, y]
    const steps = 3 + Math.floor(rnd() * 3)
    for (let s = 0; s < steps; s++) {
      heading += (rnd() - 0.5) * 1.3
      const len = (0.036 + rnd() * 0.044) * size
      x += Math.cos(heading) * len
      y += Math.sin(heading) * len
      line.push(x, y)

      // Now and then a short spur splits off.
      if (s > 0 && rnd() < spurs) {
        const spur = [x, y]
        let h = heading + (rnd() < 0.5 ? -0.95 : 0.95)
        let sx = x
        let sy = y
        for (let k = 0; k < 2; k++) {
          const l = (0.026 + rnd() * 0.026) * size
          sx += Math.cos(h) * l
          sy += Math.sin(h) * l
          spur.push(sx, sy)
          h += (rnd() - 0.5) * 1.1
        }
        branches.push(spur)
      }
    }
    branches.push(line)
  }

  return { hole, branches }
}

/**
 * The cracks a screen that joins late draws on a star that is already
 * damaged. It never saw the hits, so it cannot show the same cracks as the
 * others; these are made up from the gift id, the same on every rejoin.
 * One crack per hit, as far as `damage` (1 to 3 a hit) allows. `wear` is the
 * share of `hp` taken once that crack is there, as `crackPaths` wants it.
 */
export function restoredCracks(
  giftId: string,
  damage: number,
  hits: number,
  hp = damage,
): { seed: number; damage: number; wear: number }[] {
  const total = Math.max(0, Math.round(damage))
  if (total === 0) return []
  const count = Math.min(total, Math.max(Math.ceil(total / 3), Math.round(hits)))
  const base = hashString(giftId)
  let sum = 0
  return Array.from({ length: count }, (_, i) => {
    const d = Math.floor(total / count) + (i < total % count ? 1 : 0)
    sum += d
    return { seed: (base + i) >>> 0, damage: d, wear: Math.min(1, sum / Math.max(1, hp)) }
  })
}

/** Seconds a new crack takes to run out from the point of impact. */
const GROW = 0.16

/**
 * The crack map as a texture. Red is the crack itself with a soft shoulder
 * (the shader thresholds it, so the line stays sharp and can widen as damage
 * grows); green is a wide halo, the light that spills onto the paper around.
 */
export class CrackField {
  readonly texture: CanvasTexture
  private readonly ctx: CanvasRenderingContext2D
  /** Every crack that has stopped running, drawn once per blow and kept. */
  private readonly baked: CanvasRenderingContext2D
  private readonly size: number
  private readonly settled: Crack[] = []
  /** The crack that is still running, if any. */
  private running: Crack | null = null
  private readonly one: Crack[] = []
  /** Growth of the newest crack, 0..1. */
  private grown = 1

  constructor(size: number) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const keep = document.createElement('canvas')
    keep.width = keep.height = size
    this.size = size
    this.ctx = canvas.getContext('2d')!
    this.baked = keep.getContext('2d')!
    this.bake()
    this.texture = new CanvasTexture(canvas)
    this.texture.colorSpace = NoColorSpace
    this.texture.minFilter = this.texture.magFilter = LinearFilter
    this.texture.generateMipmaps = false
    this.draw()
  }

  /** How many cracks the star has. */
  get length(): number {
    return this.settled.length + (this.running ? 1 : 0)
  }

  /**
   * A new crack. It runs out from the point of impact, unless it is `settled`
   * already. `wear` is the star's damage share once the blow has landed.
   */
  add(seed: number, damage: number, settled = false, wear = 1): void {
    // The one before stops where it would have ended.
    if (this.running) this.settled.push(this.running)
    const crack = crackPaths(seed, damage, wear)
    if (settled) {
      this.settled.push(crack)
      this.running = null
      this.grown = 1
    } else {
      this.running = crack
      this.grown = 0
    }
    this.bake()
    if (settled) this.draw()
  }

  /** Call every frame; redraws only while a crack is still running. */
  update(dt: number): void {
    if (!this.running) return
    this.grown = Math.min(1, this.grown + dt / GROW)
    if (this.grown >= 1) {
      this.settled.push(this.running)
      this.running = null
      this.bake()
    }
    this.draw()
  }

  dispose(): void {
    this.texture.dispose()
  }

  /** Adds either the holes or the lines of some cracks to the current path, the last of them `k` of the way grown. */
  private trace(ctx: CanvasRenderingContext2D, cracks: readonly Crack[], part: 'holes' | 'lines', k: number): void {
    const { size } = this
    const px = (v: number) => (v * 0.5 + 0.5) * size
    const py = (v: number) => (0.5 - v * 0.5) * size

    ctx.beginPath()
    for (const crack of cracks) {
      if (part === 'holes') {
        const { hole } = crack
        const n = hole.length / 2
        let cx = 0
        let cy = 0
        for (let i = 0; i < n; i++) {
          cx += hole[i * 2] / n
          cy += hole[i * 2 + 1] / n
        }
        const open = Math.min(1, k * 2)
        for (let i = 0; i < n; i++) {
          const x = px(cx + (hole[i * 2] - cx) * open)
          const y = py(cy + (hole[i * 2 + 1] - cy) * open)
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.closePath()
        continue
      }

      for (const line of crack.branches) {
        const segments = line.length / 2 - 1
        const reach = segments * k
        ctx.moveTo(px(line[0]), py(line[1]))
        for (let s = 0; s < segments && s < reach; s++) {
          const share = Math.min(1, reach - s)
          const x = line[s * 2] + (line[s * 2 + 2] - line[s * 2]) * share
          const y = line[s * 2 + 1] + (line[s * 2 + 3] - line[s * 2 + 1]) * share
          ctx.lineTo(px(x), py(y))
        }
      }
    }
  }

  /**
   * Adds cracks to a canvas, as light: the wide halo in green, the crack in
   * red. All of them go down as one path, so where two cross the halo is
   * their union, not their sum: many small cracks do not add up to a wide tear.
   */
  private paint(ctx: CanvasRenderingContext2D, cracks: readonly Crack[], grown: number): void {
    if (!cracks.length) return
    const k = this.size / 256
    // Ease out: the crack shoots off and slows.
    const g = 1 - (1 - grown) ** 2
    const stroke = () => {
      this.trace(ctx, cracks, 'holes', g)
      ctx.fill()
      ctx.stroke()
      this.trace(ctx, cracks, 'lines', g)
      ctx.stroke()
    }

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineJoin = 'miter'
    ctx.lineCap = 'round'
    // The halo.
    ctx.strokeStyle = ctx.fillStyle = 'rgb(0, 90, 0)'
    ctx.shadowColor = 'rgb(0, 255, 0)'
    ctx.shadowBlur = 16 * k
    ctx.lineWidth = 3 * k
    stroke()
    // The crack.
    ctx.strokeStyle = ctx.fillStyle = 'rgb(255, 0, 0)'
    ctx.shadowColor = 'rgb(255, 0, 0)'
    ctx.shadowBlur = 9 * k
    ctx.lineWidth = 2 * k
    stroke()
    ctx.restore()
  }

  /** Redraws the kept canvas from every settled crack: once a blow, not once a frame. */
  private bake(): void {
    const { baked, size } = this
    baked.globalCompositeOperation = 'source-over'
    baked.fillStyle = '#000'
    baked.fillRect(0, 0, size, size)
    this.paint(baked, this.settled, 1)
  }

  /** The kept cracks, and over them the one that is running. */
  private draw(): void {
    const { ctx } = this
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(this.baked.canvas, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    if (this.running) {
      this.one[0] = this.running
      this.paint(ctx, this.one, this.grown)
    }
    this.texture.needsUpdate = true
  }
}

/**
 * Reads the crack map at a point given in the star's own space.
 * Returns (crack, halo), both zero away from the core. The fringe is torn
 * away where the crack value is above `crackEdge()`; the shell is split, and
 * the light shows, only along the middle of that tear.
 */
export const crackGlsl = /* glsl */ `
uniform sampler2D uCrackMap;
uniform float uDamage;
uniform float uLeak;
uniform vec3 uLid;
uniform float uCoreRadius;

vec2 crackSample(vec3 local) {
  float r = length(local);
  vec3 d = local / max(r, 1e-4);
  vec2 uv = 0.5 + 0.5 * d.xy / (1.0 + abs(d.z));
  float onCore = 1.0 - smoothstep(uCoreRadius * 1.25, uCoreRadius * 1.6, r);
  return texture2D(uCrackMap, uv).rg * onCore;
}
// The tear in the fringe widens as the star takes damage,
float crackEdge() {
  return mix(0.5, 0.14, uDamage);
}
// and so does the split in the shell that the light comes through: a hairline
// at first, most of the tear by the time the star is about to give way.
float crackOpen(float crack) {
  float from = mix(0.62, 0.2, uDamage);
  return smoothstep(from, from + 0.3, crack);
}`
