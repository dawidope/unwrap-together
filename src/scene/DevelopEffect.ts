import { EffectAttribute, ToneMappingEffect, ToneMappingMode } from 'postprocessing'
import { Uniform } from 'three'

// `toneMapping()` is the stock ToneMappingEffect macro (AgX here) and
// `resolution` / `time` are supplied by the effect pass.
const fragmentShader = /* glsl */ `
#include <tonemapping_pars_fragment>
uniform float grain;
uniform float saturation;
uniform float feather;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec3 color = inputColor.rgb;

  // The backdrop writes no depth. It is already the colour the page wants,
  // so only the things standing on it are developed.
  if (depth < 0.99999) {
    color = toneMapping(color);
    color = max(mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, saturation), 0.0);
  }

  // Grain fades out towards the border so the last pixels equal the page colour.
  vec2 border = min(uv, 1.0 - uv) * resolution / min(resolution.x, resolution.y);
  float amount = grain * smoothstep(0.0, feather, min(border.x, border.y));
  if (amount > 0.0) {
    vec2 cell = uv * resolution + floor(time * 24.0) * vec2(37.0, 17.0);
    float noise = hash(cell) + hash(cell + 71.3) - 1.0;
    vec3 film = sqrt(max(color, 0.0)) + noise * amount;
    color = film * film;
  }

  outputColor = vec4(color, inputColor.a);
}`

/**
 * The last step of the picture: AgX tone mapping for everything except the
 * backdrop, a touch of saturation, then film grain. It extends the stock postprocessing
 * ToneMappingEffect (mode AGX) and only swaps the shader body, so the tone
 * curve itself is the library's.
 */
export class DevelopEffect extends ToneMappingEffect {
  constructor({ grain, feather, saturation }: { grain: number; feather: number; saturation: number }) {
    super({ mode: ToneMappingMode.AGX })
    this.name = 'DevelopEffect'
    this.uniforms.set('grain', new Uniform(grain))
    this.uniforms.set('feather', new Uniform(feather))
    this.uniforms.set('saturation', new Uniform(saturation))
    this.setAttributes(this.getAttributes() | EffectAttribute.DEPTH)
    this.setFragmentShader(fragmentShader)
  }
}
