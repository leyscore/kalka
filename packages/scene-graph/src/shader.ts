import * as v from 'valibot'

import type { Color } from './primitives'

/**
 * Shader layers: a live WebGL drawing behind a layer's content, from Paper Shaders. The layer
 * keeps a preset, its colors, a speed and the preset's parameters; renderers that cannot run
 * shaders draw the colors as a gradient instead.
 */
export const SHADER_PRESETS = [
  'mesh-gradient',
  'grain-gradient',
  'warp',
  'swirl',
  'simplex-noise',
  'metaballs',
  'god-rays',
  'smoke-ring',
  'pulsing-border',
  'neuro-noise',
  'waves',
  'spiral',
  'dithering'
] as const
export type ShaderPreset = (typeof SHADER_PRESETS)[number]

export interface ShaderLayer {
  preset: ShaderPreset
  colors: Color[]
  /** Animation speed; 0 holds a still frame. */
  speed: number
  /** The preset's own parameters, each from 0 to 1, by name. */
  params: Record<string, number>
}

const finite = v.pipe(v.number(), v.finite())

/** A stored shader layer, from a file or an exported page; the shape a reader accepts. */
export const shaderLayerSchema: v.GenericSchema<unknown, ShaderLayer> = v.object({
  preset: v.picklist(SHADER_PRESETS),
  colors: v.pipe(
    v.array(v.object({ r: finite, g: finite, b: finite, a: finite })),
    v.maxLength(10)
  ),
  speed: finite,
  params: v.record(v.string(), finite)
})

/** Reads a shader layer from the JSON an exported page carries, or null. */
export function parseShaderLayer(json: string): ShaderLayer | null {
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), shaderLayerSchema), json)
  return parsed.success ? parsed.output : null
}

export interface ShaderParameter {
  name: string
  /** From 0 to 1, as stored. */
  defaultValue: number
  /** A count, such as how many balls or bands: the whole numbers the stored 0 to 1 spans. */
  count?: readonly [min: number, max: number]
}

/**
 * What a preset draws with. `colors` is how many it blends; when `background` is set the first
 * color is the background the others are drawn on. `defaultColors` are the colors a new layer of
 * the preset starts with, in Kalka's palette.
 */
export interface ShaderPresetInfo {
  minColors: number
  maxColors: number
  background: boolean
  defaultColors: readonly string[]
  parameters: readonly ShaderParameter[]
}

const KALKA_BLUES = ['#2f5bea', '#9db7f5', '#121214', '#efefec']
const NIGHT = '#0b0d1a'

/** Each preset's parameters and colors. */
export const SHADER_PRESET_INFO: Record<ShaderPreset, ShaderPresetInfo> = {
  'mesh-gradient': {
    minColors: 1,
    maxColors: 10,
    background: false,
    defaultColors: KALKA_BLUES,
    parameters: [
      { name: 'distortion', defaultValue: 0.8 },
      { name: 'swirl', defaultValue: 0.1 },
      { name: 'grainOverlay', defaultValue: 0 }
    ]
  },
  'grain-gradient': {
    minColors: 1,
    maxColors: 7,
    background: false,
    defaultColors: KALKA_BLUES,
    parameters: [
      { name: 'softness', defaultValue: 0.5 },
      { name: 'intensity', defaultValue: 0.5 },
      { name: 'noise', defaultValue: 0.25 }
    ]
  },
  warp: {
    minColors: 1,
    maxColors: 10,
    background: false,
    defaultColors: KALKA_BLUES,
    parameters: [
      { name: 'proportion', defaultValue: 0.45 },
      { name: 'softness', defaultValue: 1 },
      { name: 'distortion', defaultValue: 0.25 },
      { name: 'swirl', defaultValue: 0.8 }
    ]
  },
  swirl: {
    minColors: 2,
    maxColors: 11,
    background: true,
    defaultColors: [NIGHT, '#9db7f5', '#2f5bea', '#efefec'],
    parameters: [
      { name: 'bands', defaultValue: 0.3, count: [1, 11] },
      { name: 'twist', defaultValue: 0.1 },
      { name: 'softness', defaultValue: 0.2 },
      { name: 'noise', defaultValue: 0.2 }
    ]
  },
  'simplex-noise': {
    minColors: 1,
    maxColors: 10,
    background: false,
    defaultColors: ['#2f5bea', '#9db7f5', '#efefec', '#121214'],
    parameters: [
      { name: 'steps', defaultValue: 0.2, count: [1, 10] },
      { name: 'softness', defaultValue: 0.6 }
    ]
  },
  metaballs: {
    minColors: 2,
    maxColors: 9,
    background: true,
    defaultColors: [NIGHT, '#2f5bea', '#9db7f5', '#efefec'],
    parameters: [
      { name: 'count', defaultValue: 9 / 19, count: [1, 20] },
      { name: 'size', defaultValue: 0.8 }
    ]
  },
  'god-rays': {
    minColors: 3,
    maxColors: 7,
    background: true,
    defaultColors: [NIGHT, '#2f5bea', '#9db7f5', '#efefec'],
    parameters: [
      { name: 'density', defaultValue: 0.3 },
      { name: 'intensity', defaultValue: 0.8 },
      { name: 'bloom', defaultValue: 0.4 },
      { name: 'spotty', defaultValue: 0.3 }
    ]
  },
  'smoke-ring': {
    minColors: 2,
    maxColors: 11,
    background: true,
    defaultColors: [NIGHT, '#9db7f5', '#2f5bea'],
    parameters: [
      { name: 'radius', defaultValue: 0.25 },
      { name: 'thickness', defaultValue: 0.65 },
      { name: 'noise', defaultValue: 0.6 }
    ]
  },
  'pulsing-border': {
    minColors: 2,
    maxColors: 6,
    background: true,
    defaultColors: [NIGHT, '#2f5bea', '#9db7f5', '#efefec'],
    parameters: [
      { name: 'thickness', defaultValue: 0.1 },
      { name: 'roundness', defaultValue: 0.25 },
      { name: 'softness', defaultValue: 0.75 },
      { name: 'intensity', defaultValue: 0.2 }
    ]
  },
  'neuro-noise': {
    minColors: 3,
    maxColors: 3,
    background: true,
    defaultColors: [NIGHT, '#2f5bea', '#efefec'],
    parameters: [
      { name: 'brightness', defaultValue: 0.05 },
      { name: 'contrast', defaultValue: 0.3 }
    ]
  },
  waves: {
    minColors: 2,
    maxColors: 2,
    background: true,
    defaultColors: [NIGHT, '#9db7f5'],
    parameters: [
      { name: 'frequency', defaultValue: 0.25 },
      { name: 'amplitude', defaultValue: 0.5 },
      { name: 'spacing', defaultValue: 0.4 },
      { name: 'proportion', defaultValue: 0.1 }
    ]
  },
  spiral: {
    minColors: 2,
    maxColors: 2,
    background: true,
    defaultColors: [NIGHT, '#9db7f5'],
    parameters: [
      { name: 'density', defaultValue: 0.5 },
      { name: 'strokeWidth', defaultValue: 0.5 },
      { name: 'distortion', defaultValue: 0 },
      { name: 'noise', defaultValue: 0 }
    ]
  },
  dithering: {
    minColors: 2,
    maxColors: 2,
    background: true,
    defaultColors: [NIGHT, '#2f5bea'],
    parameters: [{ name: 'pixelSize', defaultValue: 1 / 19, count: [1, 20] }]
  }
}

/** A `#rrggbb` color; the defaults above are written so, and nothing else reaches this. */
function hexColor(hex: string): Color {
  const channel = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16) / 255
  return { r: channel(1), g: channel(3), b: channel(5), a: 1 }
}

function presetParams(preset: ShaderPreset): Record<string, number> {
  return Object.fromEntries(
    SHADER_PRESET_INFO[preset].parameters.map((parameter) => [
      parameter.name,
      parameter.defaultValue
    ])
  )
}

/** A new shader layer, moving slowly: a mesh gradient in Kalka's blues unless told otherwise. */
export function createShaderLayer(preset: ShaderPreset = 'mesh-gradient'): ShaderLayer {
  return {
    preset,
    colors: SHADER_PRESET_INFO[preset].defaultColors.map(hexColor),
    speed: 0.5,
    params: presetParams(preset)
  }
}

/**
 * The layer a preset makes from `current`: the speed carries over, the parameters start at the
 * preset's defaults. The colors carry over when they fit the preset as they are (same role for
 * the first color, enough of them); otherwise the preset starts from its own colors, so a list of
 * gradient colors never turns into a background by accident.
 */
export function changeShaderPreset(current: ShaderLayer, preset: ShaderPreset): ShaderLayer {
  const from = SHADER_PRESET_INFO[current.preset]
  const to = SHADER_PRESET_INFO[preset]
  const fresh = createShaderLayer(preset)
  const fits = from.background === to.background && current.colors.length >= to.minColors
  return {
    ...fresh,
    colors: fits
      ? current.colors.slice(0, to.maxColors).map((color) => ({ ...color }))
      : fresh.colors,
    speed: current.speed
  }
}

/** A parameter's value, its preset default when the layer has none. */
export function shaderParameter(layer: ShaderLayer, name: string): number {
  const parameter = SHADER_PRESET_INFO[layer.preset].parameters.find(
    (candidate) => candidate.name === name
  )
  return Object.hasOwn(layer.params, name) ? layer.params[name] : (parameter?.defaultValue ?? 0)
}

/** A count parameter's whole number, or null for a parameter that is a share from 0 to 1. */
export function shaderCount(layer: ShaderLayer, name: string): number | null {
  const range = SHADER_PRESET_INFO[layer.preset].parameters.find(
    (candidate) => candidate.name === name
  )?.count
  if (!range) return null
  const [min, max] = range
  return Math.round(min + shaderParameter(layer, name) * (max - min))
}
