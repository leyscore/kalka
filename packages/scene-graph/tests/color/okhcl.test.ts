import { describe, expect, test } from 'bun:test'

import { createDefaultNode, type SceneNode } from '@kalka/scene-graph'
import {
  clearNodeFillOkHCL,
  clearNodeStrokeOkHCL,
  colorDistance,
  getFillOkHCL,
  getStrokeOkHCL,
  okhclToRGBA,
  rgbaToOkHCL,
  setNodeFillOkHCL,
  setNodeStrokeOkHCL
} from '@kalka/scene-graph/color'

const MOSS = { r: 0.36, g: 0.55, b: 0.27, a: 0.65 }
const VIVID = { h: 145, c: 0.32, l: 0.8, a: 1 }

const paint = { type: 'SOLID', color: MOSS, opacity: MOSS.a, visible: true } as const
const painted = () =>
  createDefaultNode(() => 'card', 'RECTANGLE', {
    fills: [paint, paint],
    strokes: [{ ...paint, weight: 3, align: 'OUTSIDE' }]
  })

/** Both paints an OkHCL color can be on, behind one interface. */
const PAINTS = [
  {
    kind: 'fill',
    at: 1,
    set: setNodeFillOkHCL,
    clear: clearNodeFillOkHCL,
    get: getFillOkHCL,
    shown: ({ fills }: SceneNode) => fills[1]
  },
  {
    kind: 'stroke',
    at: 0,
    set: setNodeStrokeOkHCL,
    clear: clearNodeStrokeOkHCL,
    get: getStrokeOkHCL,
    shown: ({ strokes }: SceneNode) => strokes[0]
  }
] as const

for (const { kind, at, set, clear, get, shown } of PAINTS)
  describe(`a ${kind} picked in OkHCL`, () => {
    const picked = { h: 145, c: 0.11, l: 0.62, a: 0.45 }

    test('is shown in RGB and remembers what was picked', () => {
      const before = painted()
      const layer = { ...before, ...set(before, at, picked) }
      expect(shown(layer).color).toEqual(okhclToRGBA(picked))
      expect(shown(layer).opacity).toBe(0.45)
      expect(get(layer, at)).toEqual<unknown>({ version: 1, kind, index: at, color: picked })
      // The layer it was read from is left as it was, and so are its other paints.
      expect([shown(before).color, layer.fills[0]]).toEqual([MOSS, paint])
      expect(getFillOkHCL(layer, 0)).toBeNull()
    })

    test('is opaque without an alpha, and keeps the last values picked', () => {
      const first = { ...painted(), ...set(painted(), at, picked) }
      const again = { ...first, ...set(first, at, { h: -30, c: 0.05, l: 0.5 }) }
      expect(get(again, at)?.color).toEqual({ h: 330, c: 0.05, l: 0.5, a: 1 })
      expect(again.pluginData).toHaveLength(first.pluginData.length)
    })

    test('looks the same after a turn through OkHCL, and once that is turned off', () => {
      const layer = { ...painted(), ...set(painted(), at, rgbaToOkHCL(MOSS)) }
      const { color } = shown(layer)
      expect(colorDistance(color, MOSS)).toBeLessThan(0.5)
      expect(color.a).toBeCloseTo(MOSS.a, 6)
      const plain = { ...layer, ...clear(layer, at) }
      expect(get(plain, at)).toBeNull()
      expect(shown(plain).color).toEqual(color)
    })

    test('has the numbers of the screen its document is for', () => {
      const layer = painted()
      const wide = shown({ ...layer, ...set(layer, at, VIVID, 'display-p3') }).color
      expect(wide).toEqual(okhclToRGBA(VIVID, 'display-p3'))
      expect(shown({ ...layer, ...set(layer, at, VIVID) }).color).toEqual(
        okhclToRGBA(VIVID, 'srgb')
      )
      expect(wide).not.toEqual(okhclToRGBA(VIVID, 'srgb'))
    })

    test('cannot be on a paint that is not there', () => {
      for (const missing of [-1, 2])
        expect(() => set(painted(), missing, picked)).toThrow('not found')
    })
  })

test('a color keeps its OkHCL values only when read for the screen it was made for', () => {
  for (const space of ['srgb', 'display-p3'] as const) {
    const color = okhclToRGBA(VIVID, space)
    const again = okhclToRGBA(rgbaToOkHCL(color, space), space)
    expect(colorDistance(again, color)).toBeLessThan(1)
  }
  const wide = okhclToRGBA(VIVID, 'display-p3')
  expect(rgbaToOkHCL(wide, 'display-p3').c - rgbaToOkHCL(wide).c).toBeGreaterThan(0.02)
})

test('each fill and stroke has OkHCL values of its own', () => {
  let layer = painted()
  const pick = (changes: Partial<SceneNode>) => (layer = { ...layer, ...changes })
  const hues = () => [
    getFillOkHCL(layer, 0)?.color.h,
    getFillOkHCL(layer, 1)?.color.h,
    getStrokeOkHCL(layer, 0)?.color.h
  ]
  const hue = (h: number) => ({ h, c: 0.1, l: 0.5 })
  pick(setNodeFillOkHCL(layer, 0, hue(10)))
  expect(hues()).toEqual([10, undefined, undefined])
  pick(setNodeFillOkHCL(layer, 1, hue(20)))
  pick(setNodeStrokeOkHCL(layer, 0, hue(30)))
  expect(hues()).toEqual([10, 20, 30])
  pick(setNodeFillOkHCL(layer, 0, hue(40)))
  expect(hues()).toEqual([40, 20, 30])
  pick(clearNodeFillOkHCL(layer, 0))
  expect(hues()).toEqual([undefined, 20, 30])
  pick(clearNodeStrokeOkHCL(layer, 0))
  expect(hues()).toEqual([undefined, 20, undefined])
})
