import { describe, expect, test } from 'bun:test'

import { box, ids, paint, place, Script } from '../helpers/script'

const SHADOW = {
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 1 },
  offset: { x: 5, y: -3 },
  radius: 2,
  spread: 1,
  visible: true,
  blendMode: 'NORMAL'
}

const stroke = (weight: number, align: string) => ({ ...paint(0, 0, 0), weight, align })

describe('rescale', () => {
  test('scales a frame, its look and its layers from its top-left corner', () => {
    const figma = new Script()
    const card = figma.draw('FRAME', {
      at: [30, 40],
      size: [100, 80],
      paddingLeft: 10,
      paddingRight: 12,
      paddingTop: 6,
      paddingBottom: 8,
      itemSpacing: 5,
      cornerRadius: 7,
      strokes: [stroke(3, 'CENTER')],
      effects: [SHADOW]
    })
    const text = figma.draw('TEXT', {
      characters: 'Hi',
      fontSize: 10,
      letterSpacing: 2,
      lineHeight: 14,
      inside: card,
      at: [11, 13]
    })
    const { width } = text
    expect(width).toBeGreaterThan(0)

    card.rescale(2)

    expect(box(card)).toEqual([30, 40, 200, 160])
    expect(card).toMatchObject({
      paddingLeft: 20,
      paddingRight: 24,
      paddingTop: 12,
      paddingBottom: 16,
      itemSpacing: 10,
      cornerRadius: 14,
      strokeWeight: 6,
      effects: [{ type: 'DROP_SHADOW', offset: { x: 10, y: -6 }, radius: 4, spread: 2 }]
    })
    expect(place(text)).toEqual([22, 26])
    expect(text).toMatchObject({ fontSize: 20, letterSpacing: 4, lineHeight: 28 })
    // The browser lays glyphs out per size, so text twice as large is about twice as wide.
    expect(Math.abs(text.width - width * 2)).toBeLessThanOrEqual(1)
  })

  test('works on an instance in a component, but not on the copies of its layers', () => {
    const figma = new Script()
    const dot = figma.draw('COMPONENT')
    figma.draw('RECTANGLE', { size: [20, 10], inside: dot })
    const card = figma.draw('COMPONENT')
    const primary = dot.createInstance()
    card.appendChild(primary)
    primary.rescale(2)
    expect(primary.children[0].width).toBe(40)

    const [nested] = card.createInstance().children
    for (const copy of [nested, nested.children[0]]) {
      const before = structuredClone(figma.stored(copy))
      expect(() => copy.rescale(1)).toThrow('cannot be overridden in an instance: size')
      expect(figma.stored(copy)).toEqual(before)
    }
  })

  test('refuses scales and layers that Figma refuses', () => {
    const figma = new Script()
    const rect = figma.draw('RECTANGLE')
    expect(() => rect.rescale(0.009)).toThrow('Scale must be at least 0.01')
    expect(() => rect.rescale(Infinity)).toThrow('Scale must be a finite number')
    for (const layer of [figma.currentPage, figma.draw('SECTION')]) {
      expect(() => layer.rescale(2)).toThrow('rescale() is not supported on this node')
    }
  })
})

describe('absoluteRenderBounds', () => {
  test('covers strokes and effects, and is null for what shows no pixel', () => {
    const figma = new Script()
    const rect = figma.draw('RECTANGLE', {
      at: [3, 4],
      size: [10, 20],
      strokes: [stroke(4, 'OUTSIDE')],
      effects: [SHADOW]
    })
    expect(rect.absoluteRenderBounds).toEqual({ x: -1, y: -6, width: 26, height: 34 })
    rect.visible = false
    expect(rect.absoluteRenderBounds).toBeNull()
    expect(box(rect.absoluteBoundingBox)).toEqual([3, 4, 10, 20])
    expect(figma.draw('VECTOR').absoluteRenderBounds).toBeNull()
  })

  test('stops at the frames that clip the layer', () => {
    const figma = new Script()
    const frame = figma.draw('FRAME', { size: [100, 100], clipsContent: true })
    const outside = figma.draw('RECTANGLE', { at: [150, 0], size: [20, 20], inside: frame })
    expect(ids(frame.children)).toEqual([outside.id])
    expect(outside.absoluteRenderBounds).toBeNull()
  })
})
