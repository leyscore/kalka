import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'

/** An editor with a triangle being drawn, its pointer down on the first point to close it. */
function triangle() {
  const editor = createEditor()
  editor.setTool('PEN')
  editor.penAddVertex(100, 100)
  editor.penAddVertex(200, 100)
  editor.penAddVertex(200, 180)
  editor.penSetPendingClose(true)
  return editor
}

/** The only layer selected, which is the path the pen just made. */
function drawn(editor: ReturnType<typeof createEditor>) {
  const path = editor.getSelectedNode()
  if (!path) throw new Error('The pen left no path selected')
  return path
}

describe('the pen', () => {
  test('closes a path into a layer as large as it, and goes back to selecting', () => {
    const editor = triangle()
    editor.penCommit(true)
    const path = drawn(editor)
    expect(path).toMatchObject({ type: 'VECTOR', x: 100, y: 100, width: 100, height: 80 })
    expect(path.vectorNetwork?.vertices).toMatchObject([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 80 }
    ])
    expect(path.vectorNetwork?.segments.at(-1)).toMatchObject({ start: 2, end: 0 })
    expect(path.vectorNetwork?.regions).toEqual([{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }])
    expect(editor.state.penState).toBeNull()
    expect(editor.state.activeTool).toBe('SELECT')
    editor.dispose()
  })

  test('redo brings a drawn path back with its points and stroke', () => {
    const editor = triangle()
    editor.penCommit(true)
    const { id, vectorNetwork, strokes, fills } = drawn(editor)
    editor.undoAction()
    expect(editor.graph.getNode(id)).toBeUndefined()
    editor.redoAction()
    expect(editor.graph.getNode(id)).toMatchObject({
      name: 'Vector',
      vectorNetwork,
      strokes,
      fills
    })
    editor.dispose()
  })

  test('a drag bends both sides of a point, unless it keeps the opposite handle', () => {
    const editor = createEditor()
    editor.penAddVertex(0, 0)
    editor.penAddVertex(100, 0)
    editor.penSetDragTangent(30, 10)
    expect(editor.state.penState?.segments[0]?.tangentEnd).toEqual({ x: -30, y: -10 })
    editor.penSetDragTangent(0, 50, { keepOpposite: true })
    expect(editor.state.penState?.segments[0]?.tangentEnd).toEqual({ x: -30, y: -10 })
    expect(editor.state.penState?.pulled?.handle).toEqual({ x: 0, y: 50 })
    expect(editor.state.penState?.vertices[1]?.handleMirroring).toBe('NONE')
    editor.dispose()
  })

  test('a single point leaves nothing', () => {
    const editor = createEditor()
    editor.penAddVertex(10, 10)
    editor.penCommit(false)
    expect(editor.state.selectedIds.size).toBe(0)
    expect(editor.undo.canUndo).toBe(false)
    editor.dispose()
  })
})
