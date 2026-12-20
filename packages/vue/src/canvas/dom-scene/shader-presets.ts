import {
  defaultObjectSizing,
  defaultPatternSizing,
  ditheringFragmentShader,
  DitheringShapes,
  DitheringTypes,
  getShaderNoiseTexture,
  godRaysFragmentShader,
  grainGradientFragmentShader,
  GrainGradientShapes,
  meshGradientFragmentShader,
  metaballsFragmentShader,
  neuroNoiseFragmentShader,
  pulsingBorderFragmentShader,
  PulsingBorderAspectRatios,
  ShaderFitOptions,
  simplexNoiseFragmentShader,
  smokeRingFragmentShader,
  spiralFragmentShader,
  swirlFragmentShader,
  warpFragmentShader,
  WarpPatterns,
  wavesFragmentShader,
  type ShaderMountUniforms,
  type ShaderSizingParams
} from '@paper-design/shaders'

import {
  shaderCount,
  shaderParameter,
  SHADER_PRESET_INFO,
  type Color,
  type ShaderLayer,
  type ShaderPreset
} from '@kalka/scene-graph'

type Vec4 = [number, number, number, number]

const TRANSPARENT: Vec4 = [0, 0, 0, 0]

function sizing(
  params: Required<ShaderSizingParams>,
  changes: Partial<ShaderSizingParams> = {}
): ShaderMountUniforms {
  const merged = { ...params, ...changes }
  return {
    u_fit: ShaderFitOptions[merged.fit],
    u_scale: merged.scale,
    u_rotation: merged.rotation,
    u_originX: merged.originX,
    u_originY: merged.originY,
    u_offsetX: merged.offsetX,
    u_offsetY: merged.offsetY,
    u_worldWidth: merged.worldWidth,
    u_worldHeight: merged.worldHeight
  }
}

function vec4({ r, g, b, a }: Color): Vec4 {
  return [r, g, b, a]
}

/** The color at `index`, transparent when the layer has fewer. */
function colorAt(layer: ShaderLayer, index: number): Vec4 {
  const color = layer.colors.at(index)
  return color ? vec4(color) : TRANSPARENT
}

/** The colors a preset blends: all of them, or those after the background. */
function blended(layer: ShaderLayer, from: number, max: number): ShaderMountUniforms {
  const list = layer.colors.slice(from, from + max).map(vec4)
  return { u_colors: list, u_colorsCount: list.length }
}

/** A count parameter as the whole number it stands for. */
function steps(layer: ShaderLayer, name: string): number {
  return shaderCount(layer, name) ?? 1
}

const param = shaderParameter

/** The colors after the background a preset takes, from its info. */
function listMax(preset: ShaderPreset): number {
  const info = SHADER_PRESET_INFO[preset]
  return info.maxColors - (info.background ? 1 : 0)
}

/**
 * Each preset's fragment shader and the uniforms a layer's settings become. Settings are stored
 * from 0 to 1; counts and frequencies are spread over the range Paper Shaders' own controls use.
 */
export const SHADER_PROGRAMS: Record<
  ShaderPreset,
  { fragment: string; uniforms: (layer: ShaderLayer) => ShaderMountUniforms }
> = {
  'mesh-gradient': {
    fragment: meshGradientFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultObjectSizing),
      ...blended(layer, 0, 10),
      u_distortion: param(layer, 'distortion'),
      u_swirl: param(layer, 'swirl'),
      u_grainMixer: 0,
      u_grainOverlay: param(layer, 'grainOverlay')
    })
  },
  'grain-gradient': {
    fragment: grainGradientFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultObjectSizing),
      ...blended(layer, 0, 7),
      u_colorBack: TRANSPARENT,
      u_softness: param(layer, 'softness'),
      u_intensity: param(layer, 'intensity'),
      u_noise: param(layer, 'noise'),
      u_shape: GrainGradientShapes.corners,
      u_noiseTexture: getShaderNoiseTexture()
    })
  },
  warp: {
    fragment: warpFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultPatternSizing),
      ...blended(layer, 0, 10),
      u_proportion: param(layer, 'proportion'),
      u_softness: param(layer, 'softness'),
      u_shape: WarpPatterns.checks,
      u_shapeScale: 0.1,
      u_distortion: param(layer, 'distortion'),
      u_swirl: param(layer, 'swirl'),
      u_swirlIterations: 10,
      u_noiseTexture: getShaderNoiseTexture()
    })
  },
  swirl: {
    fragment: swirlFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultObjectSizing),
      ...blended(layer, 1, listMax('swirl')),
      u_colorBack: colorAt(layer, 0),
      u_bandCount: steps(layer, 'bands'),
      u_twist: param(layer, 'twist'),
      u_center: 0.2,
      u_proportion: 0.5,
      u_softness: param(layer, 'softness'),
      u_noiseFrequency: 0.4,
      u_noise: param(layer, 'noise')
    })
  },
  'simplex-noise': {
    fragment: simplexNoiseFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultPatternSizing, { scale: 0.6 }),
      ...blended(layer, 0, listMax('simplex-noise')),
      u_stepsPerColor: steps(layer, 'steps'),
      u_softness: param(layer, 'softness')
    })
  },
  metaballs: {
    fragment: metaballsFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultObjectSizing),
      ...blended(layer, 1, listMax('metaballs')),
      u_colorBack: colorAt(layer, 0),
      u_count: steps(layer, 'count'),
      u_size: param(layer, 'size'),
      u_noiseTexture: getShaderNoiseTexture()
    })
  },
  'god-rays': {
    fragment: godRaysFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultObjectSizing, { offsetX: 0, offsetY: -0.55 }),
      ...blended(layer, 2, listMax('god-rays') - 1),
      u_colorBack: colorAt(layer, 0),
      u_colorBloom: colorAt(layer, 1),
      u_density: param(layer, 'density'),
      u_spotty: param(layer, 'spotty'),
      u_midIntensity: 0.4,
      u_midSize: 0.2,
      u_intensity: param(layer, 'intensity'),
      u_bloom: param(layer, 'bloom'),
      u_noiseTexture: getShaderNoiseTexture()
    })
  },
  'smoke-ring': {
    fragment: smokeRingFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultObjectSizing, { scale: 0.8 }),
      ...blended(layer, 1, listMax('smoke-ring')),
      u_colorBack: colorAt(layer, 0),
      u_noiseScale: param(layer, 'noise') * 5,
      u_thickness: param(layer, 'thickness'),
      u_radius: param(layer, 'radius'),
      u_innerShape: 0.7,
      u_noiseIterations: 8,
      u_noiseTexture: getShaderNoiseTexture()
    })
  },
  'pulsing-border': {
    fragment: pulsingBorderFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultObjectSizing),
      ...blended(layer, 1, listMax('pulsing-border')),
      u_colorBack: colorAt(layer, 0),
      u_roundness: param(layer, 'roundness'),
      u_thickness: param(layer, 'thickness'),
      u_marginLeft: 0,
      u_marginRight: 0,
      u_marginTop: 0,
      u_marginBottom: 0,
      u_aspectRatio: PulsingBorderAspectRatios.auto,
      u_softness: param(layer, 'softness'),
      u_intensity: param(layer, 'intensity'),
      u_bloom: 0.25,
      u_spots: 4,
      u_spotSize: 0.5,
      u_pulse: 0.25,
      u_smoke: 0.3,
      u_smokeSize: 0.6,
      u_noiseTexture: getShaderNoiseTexture()
    })
  },
  'neuro-noise': {
    fragment: neuroNoiseFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultPatternSizing),
      u_colorBack: colorAt(layer, 0),
      u_colorMid: colorAt(layer, 1),
      u_colorFront: colorAt(layer, 2),
      u_brightness: param(layer, 'brightness'),
      u_contrast: param(layer, 'contrast')
    })
  },
  waves: {
    fragment: wavesFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultPatternSizing, { scale: 0.6 }),
      u_colorBack: colorAt(layer, 0),
      u_colorFront: colorAt(layer, 1),
      u_shape: 0,
      u_frequency: param(layer, 'frequency') * 2,
      u_amplitude: param(layer, 'amplitude'),
      u_spacing: param(layer, 'spacing') * 3,
      u_proportion: param(layer, 'proportion'),
      u_softness: 0
    })
  },
  spiral: {
    fragment: spiralFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultPatternSizing),
      u_colorBack: colorAt(layer, 0),
      u_colorFront: colorAt(layer, 1),
      u_density: param(layer, 'density') * 2,
      u_distortion: param(layer, 'distortion'),
      u_strokeWidth: param(layer, 'strokeWidth'),
      u_strokeTaper: 0,
      u_strokeCap: 0,
      u_noise: param(layer, 'noise'),
      u_noiseFrequency: 0.5,
      u_softness: 0
    })
  },
  dithering: {
    fragment: ditheringFragmentShader,
    uniforms: (layer) => ({
      ...sizing(defaultPatternSizing, { scale: 0.6 }),
      u_colorBack: colorAt(layer, 0),
      u_colorFront: colorAt(layer, 1),
      u_shape: DitheringShapes.sphere,
      u_type: DitheringTypes['4x4'],
      u_pxSize: steps(layer, 'pixelSize')
    })
  }
}
