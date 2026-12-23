import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, TOOL_SHORTCUTS, type Editor } from '@kalka/core/editor'
import { lineEndCaps } from '@kalka/scene-graph/arrow-caps'

import { handleDrawMove, startShapeDraw } from '#vue/shared/input/draw'
import type { DragState } from '#vue/shared/input/types'

let editor: Editor | null = null

afterEach(() => {
  editor?.dispose()
  editor = null
})

function drawArrow(editor: Editor, from: [number, number], to: [number, number]) {
  editor.setTool('ARROW')
  const drags: DragState[] = []
  startShapeDraw(...from, editor, (drag) => drags.push(drag))
  for (const drag of drags) {
    if (drag.type !== 'draw') continue
    handleDrawMove(drag, ...to, false)
    drag.commit()
  }
  const arrow = editor.graph.getChildren(editor.state.currentPageId).at(-1)
  if (!arrow) throw new Error('No layer was drawn')
  return arrow
}

describe('the Arrow tool', () => {
  test('takes Shift+L, as in Figma', () => {
    expect(TOOL_SHORTCUTS['Shift+KeyL']).toBe('ARROW')
    expect(TOOL_SHORTCUTS.KeyL).toBe('LINE')
  })

  test('draws a line named Arrow with a line arrowhead at its end only', () => {
    const ed = createEditor()
    editor = ed
    const arrow = drawArrow(ed, [100, 100], [300, 100])
    expect(arrow).toMatchObject({ type: 'LINE', name: 'Arrow 1', width: 200, height: 0 })
    expect(arrow.strokes).toHaveLength(1)
    expect(lineEndCaps(arrow.strokeCap, arrow.vectorNetwork)).toEqual({
      start: 'NONE',
      end: 'ARROW_LINES'
    })
    expect(ed.state.activeTool).toBe('SELECT')
    expect(drawArrow(ed, [100, 200], [100, 300]).name).toBe('Arrow 2')
  })

  test('undoes in one step', () => {
    const ed = createEditor()
    editor = ed
    const arrow = drawArrow(ed, [0, 0], [120, 40])
    ed.undo.undo()
    expect(ed.graph.getNode(arrow.id)).toBeUndefined()
    ed.undo.redo()
    const back = ed.graph.getNode(arrow.id)
    expect(back && lineEndCaps(back.strokeCap, back.vectorNetwork).end).toBe('ARROW_LINES')
  })
})
