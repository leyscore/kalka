import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'

import { applyResize, commitResizePreview } from '#vue/shared/input/resize'
import type { DragResize } from '#vue/shared/input/types'

function setup(handle: DragResize['handle'] = 'se') {
  const editor = createEditor()
  const pageId = editor.state.currentPageId
  const node = editor.graph.createNode('RECTANGLE', pageId, {
    x: 10.25,
    y: 20.25,
    width: 100,
    height: 80
  })
  editor.select([node.id])
  const drag: DragResize = {
    type: 'resize',
    handle,
    start: {
      x: handle.includes('w') ? node.x : node.x + node.width,
      y: handle.includes('n') ? node.y : node.y + node.height
    },
    nodeId: node.id,
    before: {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      vectorNetwork: null,
      fillGeometry: [],
      strokeGeometry: [],
      derivedTextGlyphs: null,
      strokes: [],
      textPathData: null,
      textPathBox: null,
      style: {}
    },
    inside: null
  }
  return { editor, nodeId: node.id, drag }
}

describe('resize snapping preferences', () => {
  // Figma desktop 126 lands a resized edge on a whole pixel at any zoom.
  test('snaps edges to whole pixels however far zoomed in', () => {
    const { editor, nodeId, drag } = setup()
    editor.state.snappingPreferences = { geometry: true, objects: false, pixelGrid: true }
    editor.state.zoom = 16

    applyResize(drag, drag.start.x + 0.4, drag.start.y + 0.4, false, editor)
    commitResizePreview(drag, editor)

    expect(editor.graph.getNode(nodeId)).toMatchObject({ width: 100.75, height: 80.75 })
  })

  test('preserves fractional edges when pixel snapping is disabled', () => {
    const { editor, nodeId, drag } = setup()
    editor.state.snappingPreferences = { geometry: true, objects: false, pixelGrid: false }

    applyResize(drag, drag.start.x + 6.3, drag.start.y + 7.4, false, editor)
    commitResizePreview(drag, editor)

    expect(editor.graph.getNode(nodeId)).toMatchObject({ width: 106.3, height: 87.4 })
  })

  test('snaps east and south edges to whole pixels', () => {
    const { editor, nodeId, drag } = setup()
    editor.state.snappingPreferences = { geometry: true, objects: false, pixelGrid: true }

    applyResize(drag, drag.start.x + 6.3, drag.start.y + 7.4, false, editor)
    commitResizePreview(drag, editor)

    expect(editor.graph.getNode(nodeId)).toMatchObject({ width: 106.75, height: 87.75 })
  })

  test('snaps west edge while preserving the opposite edge', () => {
    const { editor, nodeId, drag } = setup('w')
    editor.state.snappingPreferences = { geometry: true, objects: false, pixelGrid: true }

    applyResize(drag, drag.start.x + 4.3, drag.start.y, false, editor)
    commitResizePreview(drag, editor)

    const resized = editor.graph.getNode(nodeId)
    expect(resized?.x).toBeCloseTo(15)
    expect(resized?.width).toBeCloseTo(95.25)
  })

  test('Control bypass preserves fractional resize geometry', () => {
    const { editor, nodeId, drag } = setup()
    editor.state.snappingPreferences = { geometry: true, objects: true, pixelGrid: true }

    applyResize(drag, drag.start.x + 6.3, drag.start.y + 7.4, false, editor, true)
    commitResizePreview(drag, editor)

    expect(editor.graph.getNode(nodeId)).toMatchObject({ width: 106.3, height: 87.4 })
    expect(editor.state.snapGuides).toEqual([])
  })

  test('does not apply axis-aligned snapping to rotated resize geometry', () => {
    const { editor, nodeId, drag } = setup('e')
    editor.updateNode(nodeId, { rotation: 30 })
    editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
      x: 150,
      y: 0,
      width: 50,
      height: 50
    })

    applyResize(drag, 148, drag.start.y, false, editor)
    commitResizePreview(drag, editor)

    expect(editor.graph.getNode(nodeId)?.width).toBeCloseTo(137.75)
    expect(editor.state.snapGuides).toEqual([])
  })

  test('object edges take priority over the pixel grid', () => {
    const { editor, nodeId, drag } = setup('e')
    const pageId = editor.state.currentPageId
    editor.graph.createNode('RECTANGLE', pageId, { x: 150.4, y: 0, width: 50, height: 50 })

    applyResize(drag, 148, drag.start.y, false, editor)
    commitResizePreview(drag, editor)

    expect(editor.graph.getNode(nodeId)).toMatchObject({ width: 140.15 })
  })
})
