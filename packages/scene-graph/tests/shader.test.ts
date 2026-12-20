import { describe, expect, test } from 'bun:test'

import {
  changeShaderPreset,
  createShaderLayer,
  SHADER_PRESETS,
  parseShaderLayer,
  SHADER_PRESET_INFO,
  shaderParameter
} from '@kalka/scene-graph'

describe('shader layers', () => {
  test('a new layer has every parameter of its preset at its default', () => {
    const layer = createShaderLayer('warp')
    for (const parameter of SHADER_PRESET_INFO.warp.parameters) {
      expect(shaderParameter(layer, parameter.name)).toBe(parameter.defaultValue)
    }
  })

  test('a missing parameter reads as its default', () => {
    const layer = { ...createShaderLayer('mesh-gradient'), params: {} }
    expect(shaderParameter(layer, 'distortion')).toBe(0.8)
  })

  test('stored JSON reads back, and anything else is refused', () => {
    const layer = createShaderLayer('grain-gradient')
    expect(parseShaderLayer(JSON.stringify(layer))).toEqual(layer)
    expect(parseShaderLayer('{"preset":"unknown","colors":[],"speed":1,"params":{}}')).toBeNull()
    expect(parseShaderLayer('not json')).toBeNull()
  })

  test('every preset starts with colors it can draw', () => {
    for (const preset of SHADER_PRESETS) {
      const info = SHADER_PRESET_INFO[preset]
      const { colors } = createShaderLayer(preset)
      expect(colors.length).toBeGreaterThanOrEqual(info.minColors)
      expect(colors.length).toBeLessThanOrEqual(info.maxColors)
    }
  })

  test('changing preset keeps the speed and the colors that still fit', () => {
    const mesh = { ...createShaderLayer('mesh-gradient'), speed: 1.2 }
    const warp = changeShaderPreset(mesh, 'warp')
    expect(warp.speed).toBe(1.2)
    expect(warp.colors).toEqual(mesh.colors)
    expect(warp.params).toEqual(createShaderLayer('warp').params)
  })

  test('gradient colors never become a background: the preset starts from its own', () => {
    const mesh = createShaderLayer('mesh-gradient')
    expect(changeShaderPreset(mesh, 'metaballs').colors).toEqual(
      createShaderLayer('metaballs').colors
    )
    const swirl = createShaderLayer('swirl')
    const dithering = changeShaderPreset(swirl, 'dithering')
    expect(dithering.colors).toEqual(swirl.colors.slice(0, 2))
  })
})
