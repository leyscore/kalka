import { describe, expect, test } from 'bun:test'

import { customRef, ref } from 'vue'

import type { Fill } from '@kalka/scene-graph'
import {
  fillCategory,
  fillIsTransparent,
  fillSwatchBackground,
  useFill,
  useGradientStops
} from '@kalka/vue'

const RED = { r: 1, g: 0, b: 0, a: 1 }
const GLASS = { r: 0, g: 0, b: 1, a: 0.5 }

const fill = (props: Partial<Fill> = {}): Fill => ({
  type: 'SOLID',
  color: RED,
  opacity: 1,
  visible: true,
  ...props
})
const toGlass = () =>
  fill({
    type: 'GRADIENT_LINEAR',
    gradientStops: [
      { color: RED, position: 0 },
      { color: GLASS, position: 1 }
    ]
  })

test.each([
  ['SOLID', fill(), false, /^rgb/],
  ['SOLID', fill({ opacity: 0.5 }), true, /^rgb/],
  ['GRADIENT', toGlass(), true, /^linear-gradient/],
  ['PATTERN', fill({ type: 'PATTERN', patternElement: 'dots' }), false, /^radial-gradient/]
] as const)('a fill is %s, %p', (category, paint, isTransparent, swatch) => {
  expect(fillCategory(paint)).toBe(category)
  expect(fillIsTransparent(paint)).toBe(isTransparent)
  expect(fillSwatchBackground(paint)).toMatch(swatch)
})

test('a fill changes kind only if it is of another, and the first one is left as it was', () => {
  const current = ref(fill())
  const given: Fill[] = []
  const kinds = useFill(current, (changed) => given.push(changed))
  kinds.toSolid()
  expect(given).toEqual([])

  kinds.toGradient()
  expect(given).toMatchObject([{ type: 'GRADIENT_LINEAR', gradientStops: [{}, {}] }])
  expect(current.value).toEqual(fill())
  current.value = given[0]
  kinds.toImage()
  expect(given.map(fillCategory)).toEqual(['GRADIENT', 'IMAGE'])
})

test('a gradient changes what is past its ends, and the circle it starts from if it has one', () => {
  const current = ref(toGlass())
  const { setSpread, setFocus } = useGradientStops(current, (changed) => {
    current.value = changed
  })
  setSpread('REFLECT')
  setFocus({ x: 0.2 })
  expect(current.value).toEqual({ ...toGlass(), gradientSpread: 'REFLECT' })
  current.value = { ...current.value, gradientFocus: { x: 0.5, y: 0.5, radius: 0 } }
  setFocus({ x: 0.2 })
  setFocus({ radius: 0.1 })
  expect(current.value.gradientFocus).toEqual({ x: 0.2, y: 0.5, radius: 0.1 })
})

describe('a stop of a gradient', () => {
  function editing() {
    const current = ref(toGlass())
    const stops = useGradientStops(current, (changed) => {
      current.value = changed
    })
    return { stops, stop: (index: number) => current.value.gradientStops?.[index] }
  }

  test('keeps its opacity when its color is typed', () => {
    const { stops, stop } = editing()
    stops.updateStopColor(1, '00ff00')
    expect(stop(1)?.color).toEqual({ r: 0, g: 1, b: 0, a: 0.5 })
  })

  test('is the one typed over, even while its owner still shows another as selected', () => {
    const current = ref(toGlass())
    const given: Fill[] = []
    const selected = customRef<number>(() => ({ get: () => 0, set: () => undefined }))
    const stops = useGradientStops(current, (changed) => given.push(changed), selected)
    stops.updateStopColor(1, 'white')
    expect(given).toHaveLength(1)
    expect(given[0].gradientStops).toEqual([
      { color: RED, position: 0 },
      { color: { r: 1, g: 1, b: 1, a: 0.5 }, position: 1 }
    ])
  })

  test.each(['nope', '', 'transparent', 'blue'])('stays as it was after %p', (typed) => {
    const given: Fill[] = []
    const stops = useGradientStops(ref(toGlass()), (changed) => given.push(changed))
    stops.updateStopColor(1, typed)
    expect(given).toEqual([])
  })

  test('stays on the gradient', () => {
    const { stops, stop } = editing()
    for (const [typed, position] of [
      [125, 1],
      [-5, 0],
      [40, 0.4]
    ]) {
      stops.updateStopPosition(0, typed)
      expect(stop(0)?.position).toBe(position)
    }
  })
})
