import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, ShaderMaterial, Vector2, type Vector3 } from 'three'

/** Your own finger is bone, the other person's hand is brass (direction A). */
const OWN = new Color('#EFEAE0')
const THEIRS = new Color('#D9B878')
/** Half the side of the square a ring is drawn in, in CSS px; the ring itself is 58 px across. */
const HALF_PX = 40

export type Rings = {
  mesh: Mesh<BufferGeometry, ShaderMaterial>
  /** Moves a ring (0: yours, 1: theirs) to a point in world space and sets how visible it should become. */
  set(ring: number, at: Vector3, show: number): void
  /** Lets a ring fade out where it is. */
  hide(ring: number): void
  update(dt: number, width: number, height: number): void
  dispose(): void
}

/**
 * The two hands on the gift, as thin rings that always face the screen. One
 * draw call, drawn even while both are invisible, so that its shader exists
 * before the first hand shows.
 */
export function createRings(): Rings {
  const centre = new Float32Array(2 * 4 * 3)
  const corner = new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1])
  const tint = new Float32Array(2 * 4 * 4)
  const want = [0, 0]
  const shown = [0, 0]

  const geometry = new BufferGeometry()
  const aCentre = new BufferAttribute(centre, 3).setUsage(DynamicDrawUsage)
  const aTint = new BufferAttribute(tint, 4).setUsage(DynamicDrawUsage)
  geometry.setAttribute('position', aCentre)
  geometry.setAttribute('aCorner', new BufferAttribute(corner, 2))
  geometry.setAttribute('aTint', aTint)
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
  for (let v = 0; v < 8; v++) (v < 4 ? OWN : THEIRS).toArray(tint, v * 4)

  const material = new ShaderMaterial({
    uniforms: { uHalf: { value: new Vector2(0.1, 0.1) }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec2 aCorner;
      attribute vec4 aTint;
      uniform vec2 uHalf;
      varying vec2 vAt;
      varying vec4 vTint;
      void main() {
        vAt = aCorner;
        vTint = aTint;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        gl_Position.xy += aCorner * uHalf * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vAt;
      varying vec4 vTint;
      void main() {
        float r = length(vAt) * ${HALF_PX.toFixed(1)};
        float px = fwidth(r);
        float ring = 1.0 - smoothstep(0.75, 0.75 + px, abs(r - 29.0));
        float fill = 0.1 * (1.0 - smoothstep(29.0 - px, 29.0, r));
        // A second ring keeps leaving the first, like a ripple.
        float beat = fract(uTime / 2.2);
        float ripple = (1.0 - smoothstep(0.5, 0.5 + px, abs(r - mix(29.0, 39.0, beat)))) * 0.35 * (1.0 - beat);
        float a = max(max(ring, fill), ripple) * vTint.a;
        if (a < 0.003) discard;
        gl_FragColor = vec4(vTint.rgb * 1.6, a);
      }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  })

  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 1000

  return {
    mesh,
    set(ring, at, show) {
      for (let v = 0; v < 4; v++) at.toArray(centre, (ring * 4 + v) * 3)
      aCentre.needsUpdate = true
      want[ring] = show
    },
    hide(ring) {
      want[ring] = 0
    },
    update(dt, width, height) {
      material.uniforms.uTime.value += dt
      material.uniforms.uHalf.value.set((HALF_PX * 2) / width, (HALF_PX * 2) / height)
      for (let ring = 0; ring < 2; ring++) {
        if (shown[ring] === want[ring]) continue
        shown[ring] += (want[ring] - shown[ring]) * (1 - Math.exp(-dt * 12))
        if (Math.abs(shown[ring] - want[ring]) < 0.004) shown[ring] = want[ring]
        for (let v = 0; v < 4; v++) tint[(ring * 4 + v) * 4 + 3] = shown[ring]
        aTint.needsUpdate = true
      }
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
