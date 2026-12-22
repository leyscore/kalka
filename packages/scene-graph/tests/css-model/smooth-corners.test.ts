import { describe, expect, test } from 'bun:test'

import { createDefaultNode, type SceneNode, type Stroke } from '@kalka/scene-graph'
import { cssWrite, layerCSS, writeLayerStyle } from '@kalka/scene-graph/css-model'

const BLACK = { r: 0, g: 0, b: 0, a: 1 }

function card(props: Partial<SceneNode> = {}): SceneNode {
  const node = createDefaultNode(() => 'card', 'FRAME')
  return { ...node, width: 200, height: 100, cornerRadius: 20, cornerSmoothing: 0.6, ...props }
}

const shapeOf = (props?: Partial<SceneNode>) => layerCSS(card(props), undefined)['border-shape']

const stroke: Stroke = {
  type: 'SOLID',
  color: BLACK,
  weight: 4,
  opacity: 1,
  visible: true,
  align: 'INSIDE'
}

describe('smoothed corners as CSS', () => {
  test('their curve is a shape beside the radius, which other browsers keep', () => {
    const css = layerCSS(card(), undefined)
    expect(css['border-radius']).toBe('20px')
    // Each starts 1.6 times the radius from its tip, measured from the side it is nearer to.
    expect(css['border-shape']).toStartWith('shape(from calc(100% - 32px) 0px, curve to ')
    expect(css['border-shape']?.match(/ of 20px cw/g)).toHaveLength(4)
    expect(css['border-shape']).toContain('line to 100% calc(100% - 32px)')
  })

  test('round and square corners have none', () => {
    expect(shapeOf({ cornerSmoothing: 0 })).toBeUndefined()
    expect(shapeOf({ cornerRadius: 0 })).toBeUndefined()
    expect(shapeOf({ type: 'ELLIPSE' })).toBeUndefined()
  })

  test('a border lies between two shapes, the inner one as much less round', () => {
    const shape = shapeOf({ strokes: [stroke], strokesIncludedInLayout: true })
    const [outer, inner] = shape.split(/ (?=shape\()/)
    expect(outer).toBe(shapeOf())
    expect(inner).toContain('from calc(100% - 25.6px) 0px')
    expect(inner).toContain('of 16px cw')
  })

  test('a stroke that takes no room follows the shape by itself', () => {
    expect(shapeOf({ strokes: [stroke] })).toBe(shapeOf())
  })

  test('a layer that a shape would harm stays round', () => {
    const blur = {
      type: 'BACKGROUND_BLUR' as const,
      color: BLACK,
      offset: { x: 0, y: 0 },
      radius: 8,
      spread: 0,
      visible: true
    }
    expect(shapeOf({ effects: [blur] })).toBeUndefined()
    expect(shapeOf({ effects: [{ ...blur, visible: false }] })).toBe(shapeOf())
    const dashed = { strokes: [stroke], dashPattern: [4, 4] }
    expect(shapeOf({ ...dashed, strokesIncludedInLayout: true })).toBeUndefined()
    expect(shapeOf(dashed)).toBe(shapeOf())
  })

  test('a radius written as a token rounds plainly, to follow the token', () => {
    const css = (field: string, value: string) =>
      field === 'cornerRadius' ? 'var(--radius)' : value
    const style = writeLayerStyle(card(), { parent: undefined, css })
    expect(style['border-radius']).toBe('var(--radius)')
    expect(style['border-shape']).toBeUndefined()
    const corners = card({ independentCorners: true, topLeftRadius: 20 })
    expect(writeLayerStyle(corners, { parent: undefined, css })['border-shape']).toBeDefined()
  })

  test('new CSS keeps the smoothing, and the old shape does not stay behind', () => {
    const node = card()
    const changes = cssWrite(node, undefined, {
      ...layerCSS(node, undefined),
      'border-radius': '8px'
    })
    expect(changes.cornerRadius).toBe(8)
    expect(changes.style).toEqual({})
    expect(changes).not.toHaveProperty('cornerSmoothing')
  })

  test('a shape the author wrote is kept as written', () => {
    const own = 'inset(0px round 4px)'
    const node = card({ cornerSmoothing: 0 })
    const css = { ...layerCSS(node, undefined), 'border-shape': own }
    expect(cssWrite(node, undefined, css).style).toEqual({ 'border-shape': own })
  })
})
