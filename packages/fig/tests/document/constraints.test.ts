import { describe, expect, test } from 'bun:test'

import { instanceOf, layer, matrix, openLayers, override } from '#fig-tests/helpers/records'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { SceneNode } from '@kalka/scene-graph'

// Figma saves an instance with its own size alone. Where the layers inside go follows from their
// constraints, unless the file says it.

type Box = [x: number, y: number, width: number, height: number]

const boxed = ([x, y, width, height]: Box, fields: NodeChange = {}): NodeChange => ({
  size: { x: width, y: height },
  transform: matrix(x, y),
  ...fields
})
const boxOf = ({ x, y, width, height }: SceneNode): Box => [x, y, width, height]
const sized = (x: number, y: number) => ({ size: { x, y } })
const SCALED = { horizontalConstraint: 'SCALE', verticalConstraint: 'SCALE' } as const

describe.each(['NONE', 'HORIZONTAL'] as const)(
  'a layer placed freely in a component with layout %s',
  (stackMode) => {
    test.each<['MAX' | 'STRETCH', Box, Box]>([
      ['MAX', [80, 10, 10, 60], [180, 10, 10, 100]],
      ['STRETCH', [10, 10, 80, 60], [10, 10, 180, 100]]
    ])('follows its %s constraint in a larger instance', (horizontalConstraint, drawn, moved) => {
      const inner = layer(
        'RECTANGLE',
        boxed(drawn, {
          name: 'Inner',
          horizontalConstraint,
          verticalConstraint: 'STRETCH',
          stackPositioning: 'ABSOLUTE'
        })
      )
      const component = layer('SYMBOL', { stackMode, ...sized(100, 80) }, [inner])
      const placed = instanceOf(component, sized(200, 120))
      expect(boxOf(openLayers([component, placed]).at(placed, 'Inner'))).toEqual(moved)

      const saved: Box = [19, 23, 37, 42]
      const settled = instanceOf(component, {
        ...sized(200, 120),
        derivedSymbolData: [override([inner], boxed(saved))]
      })
      const { at } = openLayers([component, settled], { derivedBounds: true })
      expect(boxOf(at(settled, 'Inner'))).toEqual(saved)
    })

    // The two instances are each smaller than what they show, so the layer moves twice.
    test.each<[string, number, 'MAX' | 'MIN', Box, Box]>([
      ['the right', 442, 'MAX', [420, 10, 14, 20], [158, 10, 14, 20]],
      ['the left', 280, 'MIN', [16, 10, 248, 20], [16, 10, 248, 20]]
    ])(
      'keeps its distance to %s in an instance of an instance',
      (_side, width, horizontalConstraint, drawn, moved) => {
        const text = boxed(drawn, {
          name: 'Hint',
          textData: { characters: 'Search' },
          horizontalConstraint,
          stackPositioning: 'ABSOLUTE'
        })
        const field = layer('SYMBOL', { stackMode, ...sized(width, 40) }, [layer('TEXT', text)])
        const narrow = instanceOf(field, sized(240, 40))
        const narrower = instanceOf(narrow, sized(180, 40))
        const hint = openLayers([field, narrow, narrower]).at(narrower, 'Hint')
        expect(boxOf(hint)).toEqual(moved)
        expect(hint.text).toBe('Search')
      }
    )
  }
)

test.each(['VECTOR', 'ROUNDED_RECTANGLE'])(
  'a %s that scales does so without the layer beside it',
  (type) => {
    const component = layer('SYMBOL', {}, [
      layer(type, { name: 'Scaled', ...sized(20, 10), ...SCALED }),
      layer('RECTANGLE', { name: 'Fixed', ...sized(10, 10) })
    ])
    const half = instanceOf(component, sized(50, 50))
    const { at } = openLayers([component, half])
    expect(boxOf(at(half, 'Scaled'))).toEqual([0, 0, 10, 5])
    expect(boxOf(at(half, 'Fixed'))).toEqual([0, 0, 10, 10])
  }
)

// The ratio is what Figma holds an instance to while someone resizes it. It moves nothing.
describe('the ratio that an instance has to keep', () => {
  const keeping = (x: number, y: number) => ({ targetAspectRatio: { value: { x, y } } })

  test('leaves layers that scale to the size of the instance', () => {
    const glyph = layer('VECTOR', boxed([9, 3, 6, 6], { name: 'Glyph', ...SCALED }))
    const icon = layer('SYMBOL', sized(24, 24), [glyph])
    const small = instanceOf(icon, { ...sized(14, 14), ...keeping(32, 32) })
    const { at } = openLayers([icon, small])
    expect(boxOf(at(small, 'Glyph'))).toEqual([5.25, 1.75, 3.5, 3.5])
  })

  test('leaves a frame that does not scale as it is, with all that is in it', () => {
    const mark: Box = [0, 0, 56.392, 61.214]
    const dot: Box = [250, 10, 20, 20]
    const wrapper = layer('FRAME', { name: 'Wrapper', ...sized(310, 61.214) }, [
      layer('RECTANGLE', boxed(dot, { name: 'Dot', horizontalConstraint: 'MAX' })),
      layer('VECTOR', boxed(mark, { name: 'Mark', ...SCALED }))
    ])
    const logo = layer('SYMBOL', sized(310, 62), [wrapper])
    const small = instanceOf(logo, { ...sized(100, 20), ...keeping(310, 62) })
    const { at } = openLayers([logo, small])
    const near = (node: SceneNode) => boxOf(node).map((value) => Number(value.toFixed(3)))
    expect(near(at(small, 'Wrapper'))).toEqual([0, 0, 310, 61.214])
    expect(boxOf(at(small, 'Wrapper', 'Dot'))).toEqual(dot)
    expect(near(at(small, 'Wrapper', 'Mark'))).toEqual(mark)
  })
})
