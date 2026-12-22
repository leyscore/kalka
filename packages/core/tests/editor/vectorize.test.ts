import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { at, box, doAndUndo, stage } from '#core-tests/helpers/stage'

import { svgToVectorPaths } from '@kalka/core/vector'

describe('drawing an image as paths', () => {
  const traced = (path: string) => {
    const svg = `<svg viewBox="0 0 100 100"><path d="${path}" fill="#336699"/></svg>`
    return expectDefined(svgToVectorPaths(svg, { width: 200, height: 100 }), 'traced image')
  }
  const inset = () => traced('M25 10 H75 V90 H25 Z')
  const photo = at(40, 60, 200, 100)

  test('puts a frame the size of the drawing in its place, looking like the image', () => {
    const { editor, id, select, stack, selected, result } = stage([
      box('Under'),
      box('Photo', {
        ...photo,
        opacity: 0.75,
        cornerRadius: 12,
        effects: [{ type: 'LAYER_BLUR', radius: 8, visible: true }].map((effect) => ({
          ...effect,
          type: 'LAYER_BLUR' as const,
          color: { r: 0, g: 0, b: 0, a: 1 },
          offset: { x: 0, y: 0 },
          spread: 0
        }))
      }),
      box('Over')
    ])
    select('Photo')
    const made = doAndUndo(
      editor,
      () => [stack().length, selected(), result().type, result().childIds.length],
      () => editor.replaceNodeWithVectorFrame(id('Photo'), inset())
    )
    expect(made).toEqual([3, ['Photo'], 'FRAME', 1])
    expect(result()).toMatchObject({
      ...at(90, 70, 100, 80),
      opacity: 0.75,
      cornerRadius: 12,
      clipsContent: true,
      fills: [],
      effects: [{ type: 'LAYER_BLUR', radius: 8 }]
    })
    expect(editor.graph.getChildren(editor.state.currentPageId)[1]).toBe(result())
    expect(editor.graph.getNode(id('Photo'))).toBeUndefined()
  })

  test('keeps the whole box of a turned image, which turns about its middle', () => {
    const { editor, id, result } = stage([box('Photo', { ...photo, rotation: 30 })])
    editor.replaceNodeWithVectorFrame(id('Photo'), inset())
    expect(result()).toMatchObject({ ...photo, rotation: 30, clipsContent: false })
  })
})
