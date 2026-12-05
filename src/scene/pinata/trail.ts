import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Camera,
} from 'three'

const scratch = new Vector3()

/** Most samples one trail keeps. */
const MAX = 48
/** Time a point of the trail takes to fade, in ms. */
export const TRAIL_FADE_MS = 250
/** Half the width of the ribbon at its head, in CSS px. */
const HALF_WIDTH = 7
/** Samples closer together than this, in px, are merged. */
const MIN_STEP = 3

/**
 * The arc the stick leaves: a ribbon of light drawn in screen space, thick
 * and bright at the head, tapering and fading towards the tail. Every point
 * fades 250 ms after it was laid down.
 *
 * Coordinates are CSS px from the top left of the canvas; times are ms on the
 * `performance.now()` clock.
 */
export class SwingTrail {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>
  private readonly xs = new Float32Array(MAX)
  private readonly ys = new Float32Array(MAX)
  private readonly ts = new Float64Array(MAX)
  private count = 0
  private driftX = 0
  private driftY = 0
  private last = 0
  private idle = true
  private readonly vertices = new Float32Array(MAX * 2 * 3)
  private readonly position: BufferAttribute

  constructor() {
    const geometry = new BufferGeometry()
    this.position = new BufferAttribute(this.vertices, 3).setUsage(DynamicDrawUsage)
    geometry.setAttribute('position', this.position)
    const sides = new Float32Array(MAX * 2)
    const index: number[] = []
    for (let i = 0; i < MAX; i++) {
      sides[i * 2] = -1
      sides[i * 2 + 1] = 1
      if (i < MAX - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    }
    geometry.setAttribute('aSide', new BufferAttribute(sides, 1))
    geometry.setIndex(index)

    const material = new ShaderMaterial({
      uniforms: { uSize: { value: new Vector2(1, 1) }, uColor: { value: new Color('#EFEAE0') } },
      vertexShader: /* glsl */ `
        uniform vec2 uSize;
        attribute float aSide;
        varying float vSide;
        varying float vLife;
        void main() {
          vSide = aSide;
          vLife = position.z;
          gl_Position = vec4(position.x / uSize.x * 2.0 - 1.0, 1.0 - position.y / uSize.y * 2.0, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vSide;
        varying float vLife;
        void main() {
          float across = max(0.0, 1.0 - vSide * vSide);
          float a = across * sqrt(across) * max(0.0, vLife);
          // A hot core, bright enough for the bloom, inside a soft sleeve.
          gl_FragColor = vec4(uColor * (0.5 + 3.2 * a * a), a);
        }`,
      blending: AdditiveBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })

    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1000
    // Drawn from the first frame, as two triangles of no size, so its shader
    // is compiled long before the first swipe and not during it.
    this.mesh.geometry.setDrawRange(0, 6)
    this.mesh.name = 'pinata-swing-trail'
  }

  /** Starts a new trail in `color`, dropping whatever is left of the old one. */
  begin(color: string): void {
    this.count = 0
    this.driftX = this.driftY = 0
    this.mesh.material.uniforms.uColor.value.set(color)
  }

  /** Adds a sample. A time in the future makes the point appear then. */
  push(x: number, y: number, t: number): void {
    const { xs, ys, ts } = this
    if (this.count > 0) {
      const i = this.count - 1
      if (Math.hypot(x - xs[i], y - ys[i]) < MIN_STEP) return
    }
    if (this.count === MAX) {
      xs.copyWithin(0, 1)
      ys.copyWithin(0, 1)
      ts.copyWithin(0, 1)
      this.count--
    }
    xs[this.count] = x
    ys[this.count] = y
    ts[this.count] = t
    this.count++
  }

  /**
   * A swing drawn for you, for the screens that only hear about it: an arc
   * that sweeps in from one side over 110 ms, through the point (hit) or
   * under it (miss).
   */
  arc(cx: number, cy: number, radius: number, side: number, hit: boolean, now: number, color: string): void {
    this.begin(color)
    const n = 22
    const drop = hit ? 0 : radius * 1.5
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1)
      const x = cx + side * radius * (-2.3 + 2.9 * k)
      const y = cy + drop + radius * (1.5 - 2.6 * k + 1.2 * k * k)
      this.push(x, y, now + k * 110)
    }
  }

  /** The same, around a point in the world: `reach` is the radius of the arc there, in world units. */
  arcAround(
    centre: Vector3,
    reach: number,
    camera: Camera,
    width: number,
    height: number,
    side: number,
    hit: boolean,
    now: number,
    color: string,
  ): void {
    scratch.copy(centre).project(camera)
    const cx = (scratch.x * 0.5 + 0.5) * width
    const cy = (0.5 - scratch.y * 0.5) * height
    scratch.copy(centre).setY(centre.y + reach).project(camera)
    this.arc(cx, cy, Math.abs((0.5 - scratch.y * 0.5) * height - cy), side, hit, now, color)
  }

  /** A miss: the trail carries on past the star for a moment instead of dying where it is. */
  nudge(dirX: number, dirY: number, now: number): void {
    this.driftX = dirX * 0.5
    this.driftY = dirY * 0.5
    for (let i = 0; i < this.count; i++) this.ts[i] = Math.max(this.ts[i], now - TRAIL_FADE_MS * 0.45)
  }

  /** Rebuilds the ribbon. Call every frame with the canvas size in CSS px. */
  update(now: number, width: number, height: number): void {
    const { xs, ys, ts, vertices } = this
    const dt = this.last ? Math.min(50, now - this.last) : 0
    this.last = now

    // Forget the points that have faded out.
    let dead = 0
    while (dead < this.count && now - ts[dead] >= TRAIL_FADE_MS) dead++
    if (dead > 0) {
      xs.copyWithin(0, dead, this.count)
      ys.copyWithin(0, dead, this.count)
      ts.copyWithin(0, dead, this.count)
      this.count -= dead
    }
    // Points that are still to appear do not count yet.
    let n = this.count
    while (n > 0 && ts[n - 1] > now) n--

    if (n < 2) {
      if (!this.idle) {
        this.idle = true
        vertices.fill(0, 0, 12)
        this.position.needsUpdate = true
        this.mesh.geometry.setDrawRange(0, 6)
      }
      return
    }
    this.idle = false

    if (this.driftX || this.driftY) {
      for (let i = 0; i < this.count; i++) {
        xs[i] += this.driftX * dt
        ys[i] += this.driftY * dt
      }
    }

    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1)
      const b = Math.min(n - 1, i + 1)
      let nx = -(ys[b] - ys[a])
      let ny = xs[b] - xs[a]
      const len = Math.hypot(nx, ny) || 1
      nx /= len
      ny /= len

      const along = i / (n - 1)
      // Thin at the tail, full just behind the head, rounded off at the head itself.
      const w = HALF_WIDTH * along ** 1.4 * Math.min(1, (1 - along) * 6 + 0.35)
      const life = Math.max(0, 1 - (now - ts[i]) / TRAIL_FADE_MS)
      const o = i * 6
      vertices[o] = xs[i] - nx * w
      vertices[o + 1] = ys[i] - ny * w
      vertices[o + 2] = life
      vertices[o + 3] = xs[i] + nx * w
      vertices[o + 4] = ys[i] + ny * w
      vertices[o + 5] = life
    }

    this.position.needsUpdate = true
    this.mesh.geometry.setDrawRange(0, (n - 1) * 6)
    this.mesh.material.uniforms.uSize.value.set(width, height)
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
