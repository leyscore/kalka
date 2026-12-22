import { describe, expect, test } from 'bun:test'

import { paintOf } from '#core-tests/helpers/sketch'

import { createEditor } from '@kalka/core/editor'

describe('document color space', () => {
  test('converting to another color space is one undo step that restores colors and space', () => {
    const editor = createEditor()
    const id = editor.createShape('RECTANGLE', 0, 0, 100, 100)
    editor.graph.updateNode(id, {
      fills: [paintOf({ r: 1, g: 0, b: 0, a: 1 })]
    })
    const before = structuredClone(editor.graph.getNode(id)?.fills)
    const space = editor.graph.documentColorSpace
    const target = space === 'display-p3' ? 'srgb' : 'display-p3'

    editor.setDocumentColorSpace(target, 'convert')
    expect(editor.graph.documentColorSpace).toBe(target)

    editor.undoAction()
    expect(editor.graph.documentColorSpace).toBe(space)
    expect(editor.graph.getNode(id)?.fills).toEqual(before)

    editor.redoAction()
    expect(editor.graph.documentColorSpace).toBe(target)
  })

  test('assigning a color space can be undone', () => {
    const editor = createEditor()
    const space = editor.graph.documentColorSpace
    const target = space === 'display-p3' ? 'srgb' : 'display-p3'
    editor.setDocumentColorSpace(target)
    editor.undoAction()
    expect(editor.graph.documentColorSpace).toBe(space)
  })

  test('converting changes colors only, on the layers that have some', () => {
    const editor = createEditor()
    const { graph } = editor
    const red = { r: 1, g: 0, b: 0, a: 1 }
    const gradientStops = [
      { position: 0, color: red },
      { position: 1, color: { ...red, a: 0.5 } }
    ]
    const text = graph.createNode('TEXT', editor.state.currentPageId, {
      text: 'Sale',
      fills: [{ type: 'SOLID', color: red, opacity: 0.4, visible: true }],
      styleRuns: [
        {
          start: 0,
          length: 2,
          style: {
            fills: [
              { type: 'GRADIENT_LINEAR', color: red, opacity: 1, visible: true, gradientStops }
            ]
          }
        }
      ]
    })
    const plain = graph.createNode('FRAME', editor.state.currentPageId, { fills: [] })
    const target = graph.documentColorSpace === 'display-p3' ? 'srgb' : 'display-p3'

    editor.setDocumentColorSpace(target, 'convert')

    const [fill] = text.fills
    expect(fill.color).not.toEqual(red)
    expect(fill.opacity).toBe(0.4)
    const stops = text.styleRuns[0].style.fills?.[0].gradientStops ?? []
    expect(stops.map(({ color }) => color.a)).toEqual([1, 0.5])
    expect(stops[0].color).toEqual(fill.color)
    expect(plain.source.editedFields).toEqual([])
  })
})
