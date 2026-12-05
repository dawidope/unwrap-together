import { ToneMappingEffect, ToneMappingMode } from 'postprocessing'
import { Uniform, Vector2, Vector3 } from 'three'
import type { Rgb } from './agx'

// `toneMapping()` is the stock ToneMappingEffect macro (AgX here);
// `inputBuffer`, `resolution` and `time` are supplied by the effect pass.
const fragmentShader = /* glsl */ `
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
  return exp2(mix(paper, pool, inset(uv, true)));
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  // The scene is drawn over nothing. Its alpha says how much of the pixel it
  // covers; the backdrop fills the rest, and the sum is developed as one
  // picture, so glow, particles, shadows and edges all meet the paper the
  // same way. Alpha is read before bloom, which would otherwise add to it.
  //
  // In the last few pixels before the border the scene itself fades out, so
  // that nothing, not even a glow, keeps the border off the page colour.
  vec2 border = min(uv, 1.0 - uv) * resolution / min(resolution.x, resolution.y);
  float present = smoothstep(0.0, feather * 0.2, min(border.x, border.y));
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
