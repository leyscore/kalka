import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@kalka/core/figma-api'

import { Script } from '../helpers/script'

/** A hugging row with a rectangle 20 px high for each width. */
function row(itemSpacing: number, ...widths: number[]) {
  const figma = new Script()
  const frame = figma.draw('FRAME', {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizingMode: 'AUTO',
    counterAxisSizingMode: 'AUTO',
    itemSpacing
  })
  const add = (width: number, height = 20) =>
    figma.draw('RECTANGLE', { size: [width, height], inside: frame })
  return { figma, frame, add, layers: widths.map((width) => add(width)) }
}

describe('geometry reads after edits', () => {
  test('a hugging parent has its new size as soon as a layer is added or resized', () => {
    const { frame, add, layers } = row(10, 40)
    expect([frame.width, frame.height]).toEqual([40, 20])
    const second = add(60, 30)
    expect([frame.width, frame.height, second.x]).toEqual([110, 30, 50])

    layers[0].resize(80, 20)
    expect([frame.width, second.x]).toEqual([150, 90])
    expect(second.absoluteBoundingBox.x - frame.absoluteBoundingBox.x).toBe(90)
  })

  test('removing a layer or changing the spacing moves the others before the next read', () => {
    const { frame, layers } = row(10, 40, 50, 60)
    const [first, second, third] = layers
    first.remove()
    expect(second.x).toBe(0)
    frame.itemSpacing = 0
    expect([third.x, frame.width]).toEqual([50, 110])
  })

  test('another API on the same graph sees an edit that nothing read yet', () => {
    const { figma, frame, layers } = row(10, 40)
    expect(frame.width).toBe(40)
    // A script resizes the layer and fails before its tool lays the edit out.
    layers[0].resize(90, 20)
    expect(new FigmaAPI(figma.graph).getNodeById(frame.id)?.width).toBe(90)
  })

  test('reading again lays nothing out', () => {
    const { figma, frame, layers } = row(10, 100)
    const read = () => [frame.width, layers[0].x, frame.absoluteTransform]
    const before = read()
    const updated: string[] = []
    const stop = figma.graph.onNodeEvents({ updated: (id) => updated.push(id) })
    expect(read()).toEqual(before)
    stop()
    expect(updated).toEqual([])
  })
})
