import { describe, expect, test } from 'bun:test'

import { closeAfterTest, drawnStage } from '#core-tests/helpers/canvas/editor'
import { at, box } from '#core-tests/helpers/stage'

/** The regions of two squares of 100, the second 50 to the right of the first. */
async function squares() {
  const { editor, page, select } = await drawnStage(
    box('Left', at(0, 0, 100, 100)),
    box('Right', at(50, 0, 100, 100))
  )
  select('Left', 'Right')
  const builder = editor.beginShapeBuilder()
  if (!builder) throw new Error('two shapes gave no builder')
  closeAfterTest(() => builder.dispose())
  const region = (x: number) => builder.faceAt(x, 50) ?? -1
  return {
    editor,
    builder,
    regions: { left: region(25), both: region(75), right: region(125) },
    /** What is on the page, as `[type, left, right]` from left to right. */
    layers: () =>
      editor.graph
        .getChildren(page)
        .map(({ type, x, width }) => [type, x, x + width] as const)
        .toSorted((a, b) => a[1] - b[1])
  }
}
const UNTOUCHED = [
  ['RECTANGLE', 0, 100],
  ['RECTANGLE', 50, 150]
]

describe('the shape builder', () => {
  test('cuts shapes into the regions they make together', async () => {
    const { builder, regions } = await squares()
    expect(builder.outlines()).toHaveLength(3)
    expect(new Set(Object.values(regions))).toEqual(new Set([0, 1, 2]))
    expect(builder.faceAt(300, 300)).toBeNull()
  })

  test('merges regions into one shape, and cuts them out of the others', async () => {
    const { editor, builder, regions, layers } = await squares()
    expect(builder.apply([regions.left, regions.both], 'merge')).toBe(true)
    expect(layers()).toEqual([
      ['VECTOR', 0, 100],
      ['VECTOR', 100, 150]
    ])
    expect(builder.outlines()).toHaveLength(2)
    editor.undoAction()
    expect(layers()).toEqual(UNTOUCHED as never)
  })

  test('removes a region from every shape', async () => {
    const { editor, builder, regions, layers } = await squares()
    expect(builder.apply([regions.both], 'remove')).toBe(true)
    expect(layers().map(([, left, right]) => [left, right])).toEqual([
      [0, 50],
      [100, 150]
    ])
    editor.undoAction()
    expect(layers()).toEqual(UNTOUCHED as never)
  })
})
