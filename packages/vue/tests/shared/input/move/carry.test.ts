import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages, type Sketch } from '#vue-tests/shared/input/stage'

import { carriedView, layersSeen } from '#vue/canvas/carried-view'
import { viewOf } from '#vue/canvas/svg-overlay/draw'
import { handleMoveMove, handleMoveUp } from '#vue/shared/input/move'
import { CARRIED_FROM } from '#vue/shared/input/move/carry'
import { createSelectionMoveDrag } from '#vue/shared/input/select/move'

afterEach(strikeStages)

const names = Array.from({ length: CARRIED_FROM }, (_, index) => `screen ${index}`)

/** A page of screens in a row, all selected, with a press on the first one. */
function pressedPage(more: Record<string, Sketch> = {}) {
  const screens = names.map((name, index): [string, Sketch] => [
    name,
    ['FRAME', [index * 200, 0, 100, 100]]
  ])
  const stage = setStage({ ...Object.fromEntries(screens), ...more })
  stage.select(...names)
  const { editor } = stage
  const drag = createSelectionMoveDrag(50, 50, 50, 50, editor, false)
  const moveTo = (x: number, y: number) => handleMoveMove(drag, x, y, x, y, editor)
  return { ...stage, drag, moveTo, drop: () => handleMoveUp(drag, editor) }
}

describe('a drag of everything on a page', () => {
  test('carries the page as one, and writes each place at the drop', () => {
    const { editor, moveTo, drop, spot } = pressedPage()
    let previews = 0
    editor.onEditorEvent('node:previewUpdated', () => previews++)
    moveTo(80, 90)
    expect(editor.state.carried).toMatchObject({ dx: 30, dy: 40 })
    expect(editor.state.carried?.ids.size).toBe(CARRIED_FROM)
    expect(spot('screen 1')).toEqual([200, 0])

    drop()
    expect(previews).toBe(0)
    expect(editor.state.carried).toBeNull()
    expect(spot('screen 0')).toEqual([30, 40])
    expect(spot('screen 1')).toEqual([230, 40])
  })

  test('is one step to undo and redo', () => {
    const { editor, moveTo, drop, spot } = pressedPage()
    moveTo(80, 90)
    drop()
    editor.undoAction()
    expect(spot('screen 1')).toEqual([200, 0])
    expect(editor.undo.canUndo).toBe(false)
    editor.redoAction()
    expect(spot('screen 1')).toEqual([230, 40])
  })

  test('leaves nothing to undo when it ends where it began', () => {
    const { editor, moveTo, drop } = pressedPage()
    moveTo(80, 90)
    moveTo(50, 50)
    drop()
    expect(editor.undo.canUndo).toBe(false)
    expect(editor.state.carried).toBeNull()
  })

  test('carries the rest of the page past a locked background, which stays', () => {
    const { editor, moveTo, drop, spot, id, layer } = pressedPage({
      sky: ['FRAME', [-500, -500, 20000, 2000], { locked: true }]
    })
    let previews = 0
    editor.onEditorEvent('node:previewUpdated', () => previews++)
    moveTo(80, 90)
    const { state } = editor
    expect(state.carried?.held).toEqual(new Set([id('sky')]))
    const { view, held } = layersSeen(state, editor)
    const placing = { graph: editor.graph, view, held, overlays: {} }
    const seen = (name: string) => viewOf(placing, layer(name)).panX
    expect([seen('screen 0') - state.panX, seen('sky') - state.panX]).toEqual([30, 0])

    drop()
    expect(previews).toBe(0)
    expect(spot('screen 1')).toEqual([230, 40])
    expect(spot('sky')).toEqual([-500, -500])
  })

  test('shows each layer moving when one on the page stays', () => {
    const { editor, moveTo, drop, spot } = pressedPage({ other: ['FRAME', [0, 900, 100, 100]] })
    moveTo(80, 90)
    expect(editor.state.carried).toBeNull()
    expect(spot('screen 1')).toEqual([230, 40])
    drop()
    expect(spot('other')).toEqual([0, 900])
  })
})

test('layers are drawn from a view moved by what a drag carries, on its page only', () => {
  const { editor } = setStage()
  Object.assign(editor.state, { panX: 10, panY: 20, zoom: 0.5 })
  expect(carriedView(editor.state, editor)).toEqual({ panX: 10, panY: 20, zoom: 0.5 })
  editor.setCarried({ ids: new Set(), dx: 100, dy: -40 })
  expect(carriedView(editor.state, editor)).toEqual({ panX: 60, panY: 0, zoom: 0.5 })
  const elsewhere = { ...editor.state, currentPageId: 'another page' }
  expect(carriedView(elsewhere, editor)).toEqual({ panX: 10, panY: 20, zoom: 0.5 })
})
