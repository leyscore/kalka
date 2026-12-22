import { describe, expect, test } from 'bun:test'

import type { Effect } from '@kalka/scene-graph'

import { Script, write } from './helpers/script'

// Accepted shapes, read-back values and rejections were recorded by running the
// same assignments against a rectangle in live Figma.

const CLEAR = { r: 0, g: 0, b: 0, a: 0 }
const FAINT = { ...CLEAR, a: 0.25 }
const DOWN = { x: 0, y: 4 }

const shadow = (changes: object = {}) => ({
  type: 'DROP_SHADOW',
  color: FAINT,
  offset: DOWN,
  radius: 8,
  visible: true,
  blendMode: 'NORMAL',
  ...changes
})
const blur = (changes: object = {}) => ({
  type: 'LAYER_BLUR',
  radius: 4,
  visible: true,
  ...changes
})

const layerWith = (...effects: unknown[]) => new Script().draw('RECTANGLE', { effects })

describe('effects read back', () => {
  test('a shadow with the fields that Figma fills in', () => {
    const filledIn = { spread: 0, showShadowBehindNode: true, boundVariables: {} }
    expect(layerWith(shadow()).effects as unknown[]).toEqual([shadow(filledIn)])
  })

  test('the spread of a shadow, and whether it shows behind the layer', () => {
    const given = { spread: 2, showShadowBehindNode: false }
    expect(layerWith(shadow(given)).effects[0]).toMatchObject(given)
  })

  test.each(['DROP_SHADOW', 'INNER_SHADOW'])('%s blends normally rather than through', (type) => {
    const { effects } = layerWith(shadow({ type, blendMode: 'PASS_THROUGH' }))
    expect(effects[0]).toMatchObject({ type, blendMode: 'NORMAL' })
  })

  test.each([
    ['LAYER_BLUR', {}],
    ['BACKGROUND_BLUR', { blurType: 'NORMAL' }]
  ])('a %s with its blur type and nothing of a shadow', (type, given) => {
    expect(layerWith(blur({ type, ...given })).effects as unknown[]).toEqual([
      blur({ type, blurType: 'NORMAL', boundVariables: {} })
    ])
  })

  test('the foreground blur of a .fig file as a layer blur', () => {
    const figma = new Script()
    const rect = figma.draw('RECTANGLE')
    const imported: Effect = {
      type: 'FOREGROUND_BLUR',
      radius: 6,
      visible: true,
      color: CLEAR,
      offset: { x: 0, y: 0 },
      spread: 0
    }
    figma.graph.updateNode(rect.id, { effects: [imported] })
    expect(rect.effects[0]).toMatchObject({ type: 'LAYER_BLUR', radius: 6 })
  })

  test('the effects that a script read before', () => {
    const rect = layerWith(shadow(), blur())
    const { effects } = rect
    rect.effects = effects
    expect(rect.effects).toHaveLength(2)
    expect(rect.effects).toEqual(effects)
  })

  test('progressive blur, noise, texture and glass', () => {
    const start = { x: 0, y: 0.5 }
    const progressive = { blurType: 'PROGRESSIVE', startRadius: 2, startOffset: start }
    const [black, white] = [0, 1].map((shade) => ({ r: shade, g: shade, b: shade, a: 1 }))
    const grain = { noiseSize: 0.5, density: 0.4 }
    const colors = { color: black, secondaryColor: white }
    const light = { lightAngle: 45, lightIntensity: 0.5, dispersion: 0.2 }
    const effects = [
      { type: 'LAYER_BLUR', radius: 12, ...progressive, endOffset: { x: 1, y: 0.5 } },
      { type: 'NOISE', noiseType: 'DUOTONE', ...colors, ...grain, blendMode: 'NORMAL' },
      { type: 'TEXTURE', noiseSize: 0.5, radius: 8, clipToShape: true },
      { type: 'GLASS', radius: 8, refraction: 0.3, depth: 2, ...light }
    ].map((effect) => ({ ...effect, visible: true, boundVariables: {} }))
    expect(layerWith(...effects).effects as unknown[]).toEqual(effects)
  })
})

describe('effects refused', () => {
  test.each([
    ['missing required fields', { type: 'DROP_SHADOW', blur: 12 }],
    ['a negative radius', shadow({ radius: -5 })],
    ['a NaN radius', shadow({ radius: Number.NaN })],
    ['an infinite radius', shadow({ radius: Infinity })],
    ['an infinite offset', shadow({ offset: { x: Infinity, y: 0 } })],
    ['an incomplete offset', shadow({ offset: { x: 0 } })],
    ['an infinite spread', shadow({ spread: -Infinity })],
    ['an infinite blur', blur({ radius: Infinity })],
    ['an unknown type', { type: 'NOT_AN_EFFECT' }],
    ['a foreground blur', blur({ type: 'FOREGROUND_BLUR' })],
    ['an unknown key', shadow({ foo: 1 })],
    ['no blend mode', shadow({ blendMode: undefined })],
    ['an unknown blend mode', shadow({ blendMode: 'NOPE' })],
    [
      'showShadowBehindNode on an inner shadow',
      shadow({ type: 'INNER_SHADOW', showShadowBehindNode: true })
    ],
    ['shadow fields on a blur', blur({ color: FAINT, offset: { x: 0, y: 0 }, spread: 0 })],
    ['a color without alpha', shadow({ color: { r: 0, g: 0, b: 0 } })],
    ['a color channel above 1', shadow({ color: { r: 2, g: 0, b: 0, a: 1 } })]
  ])('%s, and the layer keeps what it had', (_name, bad) => {
    const rect = layerWith(shadow())
    const before = rect.effects
    expect(() => write(rect, 'effects', [bad])).toThrow('Property "effects" failed validation')
    expect(rect.effects).toEqual(before)
  })

  test('an effect that is not in a list', () => {
    expect(() => write(layerWith(), 'effects', shadow())).toThrow(
      'Property "effects" failed validation'
    )
  })

  test('with the place of the mistake', () => {
    expect(() => layerWith(shadow({ radius: -5 }))).toThrow('at [0].radius')
    expect(() => layerWith(shadow(), shadow({ foo: 1 }))).toThrow('[1]')
  })

  test('Figma’s shaders, which Kalka does not model yet', () => {
    expect(() => layerWith({ type: 'SHADER', visible: true, id: 'x' })).toThrow(
      'SHADER effects are not supported'
    )
  })
})
