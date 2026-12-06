import { ToneMappingEffect, ToneMappingMode } from 'postprocessing'
import { Uniform, Vector2, Vector3, Vector4 } from 'three'
import type { Rgb } from './agx'

// `toneMapping()` is the stock ToneMappingEffect macro (AgX here);
// `inputBuffer`, `resolution` and `time` are supplied by the effect pass.
/** How many fairy lights the backdrop can hold. */
export const BOKEH_MAX = 14

const fragmentShader = /* glsl */ `
#define BOKEH_MAX ${BOKEH_MAX}
#include <tonemapping_pars_fragment>
uniform float grain;
uniform float saturation;
uniform float feather;
uniform vec3 poolCore;
uniform vec3 poolMid;
uniform vec3 paper;
uniform float poolMidAt;
uniform vec2 poolCentre;
uniform vec2 poolRadius;
uniform vec4 bokehAt[BOKEH_MAX];
uniform vec3 bokehTint[BOKEH_MAX];
uniform vec4 bokehBand;
uniform int bokehCount;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// How far inside the canvas a point is: 0 on the border, 1 past the feather.
float inset(vec2 uv, bool rounded) {
  vec2 border = min(uv, 1.0 - uv) * resolution / min(resolution.x, resolution.y);
  if (!rounded) return smoothstep(0.0, feather, min(border.x, border.y));
  return smoothstep(0.0, 1.0, 1.0 - length(clamp(1.0 - border / feather, 0.0, 1.0)));
}

// Fairy lights far behind the subject, as a fast lens draws them: flat discs
// of light with a slightly brighter rim. Positions and radii are in units of
// the short side of the canvas, measured from the top left.
vec3 bokeh(vec2 p) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < BOKEH_MAX; i++) {
    if (i >= bokehCount) break;
    vec4 light = bokehAt[i];
    float d = length(p - light.xy) / light.z;
    if (d < 1.0) {
      float disc = smoothstep(1.0, 0.72, d) * (0.8 + 0.2 * smoothstep(0.45, 0.9, d));
      float twinkle = 1.0 + bokehBand.z * sin(time * (0.6 + 0.9 * fract(light.w * 3.7)) + light.w * 6.2832);
      sum += bokehTint[i] * (disc * twinkle);
    }
  }
  return sum;
}

// The seamless paper and the pool of light on it, as scene light. The three
// colours are log2 of scene-linear values; mixing exposures keeps the gradient
// even on screen, and the ends develop into exactly the colours of the theme.
vec3 backdrop(vec2 uv) {
  vec2 p = vec2(uv.x, 1.0 - uv.y);
  float d = smoothstep(0.0, 1.0, clamp(length((p - poolCentre) / poolRadius), 0.0, 1.0));
  vec3 pool = d < poolMidAt
    ? mix(poolCore, poolMid, d / poolMidAt)
    : mix(poolMid, paper, (d - poolMidAt) / (1.0 - poolMidAt));
  // Settle into the page colour along the border of the canvas.
  float inside = inset(uv, true);
  vec3 light = exp2(mix(paper, pool, inside));
  // The lights are on the backdrop, so they settle into the page colour with it.
  if (bokehBand.w > 0.0 && p.y > bokehBand.x && p.y < bokehBand.y && inside > 0.0) {
    light += bokeh(p * resolution / min(resolution.x, resolution.y)) * (inside * bokehBand.w);
  }
  return light;
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  // The scene is drawn over nothing. Its alpha says how much of the pixel it
  // covers; the backdrop fills the rest, and the sum is developed as one
  // picture, so glow, particles, shadows and edges all meet the paper the
  // same way. Alpha is read before bloom, which would otherwise add to it.
  //
  // In the last few pixels before the border the scene itself fades out, so
  // that nothing, not even a glow, keeps the border off the page colour. The
  // fade ends one pixel in, so the outermost pixels hold none of the scene at
  // all: a bauble or a scrap of confetti lying across the border cannot tint it.
  float shortSide = min(resolution.x, resolution.y);
  vec2 border = min(uv, 1.0 - uv) * resolution / shortSide;
  float present = smoothstep(0.0, feather * 0.2, min(border.x, border.y) - 1.0 / shortSide);
  float cover = clamp(texture2D(inputBuffer, uv).a, 0.0, 1.0) * present;
  vec3 color = toneMapping(inputColor.rgb * present + (1.0 - cover) * backdrop(uv));
  color = max(mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, saturation), 0.0);

  // Grain fades out towards the border so the last pixels equal the page colour.
  float amount = grain * inset(uv, false);
  if (amount > 0.0) {
    vec2 cell = uv * resolution + mod(floor(time * 24.0), 997.0) * vec2(37.0, 17.0);
    float noise = hash(cell) + hash(cell + 71.3) - 1.0;
    vec3 film = sqrt(color) + noise * amount;
    color = film * film;
  }

  outputColor = vec4(color, 1.0);
}`

/** The backdrop as scene light: see `undevelop` in agx.ts. */
export interface BackdropLight {
  core: Rgb
  mid: Rgb
  paper: Rgb
  midAt: number
  centre: readonly [number, number]
  radius: readonly [number, number]
}

/**
 * The last step of the picture. It lays the scene over the backdrop, develops
 * the result with AgX, adds a touch of saturation and film grain.
 *
 * It extends the stock postprocessing ToneMappingEffect (mode AGX) and only
 * swaps the shader body, so the tone curve itself is the library's.
 */
export class DevelopEffect extends ToneMappingEffect {
  /**
   * The fairy lights on the backdrop, behind everything (see `festive/bokeh.ts`). Each is a disc:
   * x, y and radius in units of the short side of the canvas, from the top left, and a number
   * 0..1 that sets its twinkle apart from the others'.
   */
  readonly bokehAt = Array.from({ length: BOKEH_MAX }, () => new Vector4(0, 0, 0, 0))
  /** The light of each disc, scene-linear. Black is off. */
  readonly bokehTint = Array.from({ length: BOKEH_MAX }, () => new Vector3())
  /**
   * x, y: the band of the canvas the lights are in, as shares of its height from the top (nothing
   * is computed outside it); z: how much they twinkle; w: their level, 0 = no lights at all.
   */
  readonly bokehBand = new Vector4(0, 1, 0, 0)

  /** How many of the lights are hung: the shader looks at no more than these. */
  set bokehCount(n: number) {
    this.uniforms.get('bokehCount')!.value = Math.max(0, Math.min(BOKEH_MAX, Math.floor(n)))
  }
  get bokehCount(): number {
    return this.uniforms.get('bokehCount')!.value as number
  }

  constructor({ grain, feather, saturation }: { grain: number; feather: number; saturation: number }) {
    super({ mode: ToneMappingMode.AGX })
    this.name = 'DevelopEffect'
    this.uniforms.set('grain', new Uniform(grain))
    this.uniforms.set('feather', new Uniform(feather))
    this.uniforms.set('saturation', new Uniform(saturation))
    this.uniforms.set('poolCore', new Uniform(new Vector3()))
    this.uniforms.set('poolMid', new Uniform(new Vector3()))
    this.uniforms.set('paper', new Uniform(new Vector3()))
    this.uniforms.set('poolMidAt', new Uniform(0.5))
    this.uniforms.set('poolCentre', new Uniform(new Vector2(0.5, 0.5)))
    this.uniforms.set('poolRadius', new Uniform(new Vector2(1, 1)))
    this.uniforms.set('bokehAt', new Uniform(this.bokehAt))
    this.uniforms.set('bokehTint', new Uniform(this.bokehTint))
    this.uniforms.set('bokehBand', new Uniform(this.bokehBand))
    this.uniforms.set('bokehCount', new Uniform(0))
    this.setFragmentShader(fragmentShader)
  }

  setBackdrop(light: BackdropLight): void {
    const u = this.uniforms
    const log = (c: Rgb, out: Vector3) =>
      out.set(Math.log2(Math.max(c[0], 1e-6)), Math.log2(Math.max(c[1], 1e-6)), Math.log2(Math.max(c[2], 1e-6)))
    log(light.core, u.get('poolCore')!.value)
    log(light.mid, u.get('poolMid')!.value)
    log(light.paper, u.get('paper')!.value)
    u.get('poolMidAt')!.value = light.midAt
    u.get('poolCentre')!.value.set(light.centre[0], light.centre[1])
    u.get('poolRadius')!.value.set(light.radius[0], light.radius[1])
  }
}
