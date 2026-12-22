import { afterEach, describe, expect, test } from 'bun:test'

import { draw, startDrawing } from '#vue-tests/shared/input/drawing'
import { setStage, strikeStages, type Stage } from '#vue-tests/shared/input/stage'

import { SceneGraph } from '@kalka/scene-graph'

import { handleDrawMove } from '#vue/shared/input/draw'

afterEach(strikeStages)

/** Whether the editor is between a press and its release, for its user and for its history. */
const midway = ({ editor }: Stage) => [editor.isInteractiveEditing(), editor.undo.isBatching]

describe('where a layer is drawn', () => {
  // Figma desktop 126 draws 28 × 22 at (3, 50) from this stroke.
  test('is on whole pixels, unless the pixel grid is off', () => {
    const stroke = (s: Stage) => draw(s, 'RECTANGLE', [3.3, 50.4], [30.7, 71.8])
    expect(stroke(setStage())).toMatchObject({ x: 3, y: 50, width: 28, height: 22 })

    const s = setStage()
    s.editor.state.snappingPreferences = { geometry: true, objects: true, pixelGrid: false }
    expect(stroke(s)).toMatchObject({
      x: 3.3,
      y: 50.4,
      width: expect.closeTo(27.4),
      height: expect.closeTo(21.4)
    })
  })

  test('is up to the edges of its frame when both ends of the stroke are near them', () => {
    const s = setStage({ frame: ['FRAME', [0, 0, 400, 300]] })
    const drawn = draw(s, 'RECTANGLE', [3, 3], [397, 120])
    expect(drawn).toMatchObject({ parentId: s.id('frame'), x: 0, y: 0, width: 400 })
    expect(s.editor.state.snapGuides).toEqual([])
  })

  test('is a square toward the pointer while Shift is held', () => {
    const drawn = draw(setStage(), 'FRAME', [100, 100], [50, 70], true)
    expect(drawn).toMatchObject({ x: 50, y: 50, width: 50, height: 50 })
  })

  // Figma puts text drawn between two items of a row there.
  test('is among the layers of a row, at the start of the stroke, until undone', () => {
    const s = setStage({
      row: [
        'FRAME',
        [0, 0, 400, 50],
        { layoutMode: 'HORIZONTAL' },
        { first: ['RECTANGLE', [0, 0, 50, 50]], second: ['RECTANGLE', [100, 0, 50, 50]] }
      ]
    })
    const { id } = draw(s, 'TEXT', [70, 20], [90, 40])
    const around = [s.id('first'), s.id('second')]
    expect(s.layer('row').childIds).toEqual(around.toSpliced(1, 0, id))
    s.editor.undoAction()
    expect(s.layer('row').childIds).toEqual(around)
    expect(s.editor.undo.canUndo).toBe(false)
  })
})

describe('drawing', () => {
  test('only shows the layer until the release, which makes it one step to undo', () => {
    const s = setStage()
    const { editor } = s
    const drag = startDrawing(s, 'FRAME', [100, 100])
    const drawn = () => editor.graph.getNode(drag.nodeId)
    const { sceneVersion } = editor.state
    const updated: string[] = []
    editor.onEditorEvent('node:updated', (id) => updated.push(id))
    handleDrawMove(drag, 180, 150, false)
    handleDrawMove(drag, 220, 170, false)

    const size = { x: 100, y: 100, width: 120, height: 70 }
    expect(drawn()).toMatchObject(size)
    expect(updated).toEqual([])
    expect(editor.state.sceneVersion).toBe(sceneVersion)
    expect(editor.isInteractiveEditing()).toBe(true)
    expect(editor.undo.canUndo).toBe(false)

    drag.commit()
    expect(midway(s)).toEqual([false, false])
    expect(editor.state.activeTool).toBe('SELECT')
    editor.undoAction()
    expect(drawn()).toBeUndefined()
    expect(editor.undo.canUndo).toBe(false)
    editor.redoAction()
    expect(drawn()).toMatchObject(size)
    drag.cancel()
    expect(drawn()).toBeDefined()
  })

  test('leaves nothing once cancelled, whatever input still comes', () => {
    const s = setStage()
    const drag = startDrawing(s, 'FRAME', [100, 100])
    handleDrawMove(drag, 150, 150, false)
    drag.cancel()
    drag.cancel()
    handleDrawMove(drag, 250, 250, false)
    drag.commit()
    expect(s.outline()).toBe('')
    expect(midway(s)).toEqual([false, false])
    expect(s.editor.undo.canUndo).toBe(false)
  })

  test('ends with its document: neither is in the history of the next one', () => {
    const s = setStage()
    const { editor } = s
    editor.createShape('RECTANGLE', 0, 0, 20, 20)
    const step = editor.undo.undoLabel
    const drag = startDrawing(s, 'FRAME', [100, 100])

    const next = new SceneGraph()
    const layer = next.createNode('RECTANGLE', next.getPages()[0].id, { x: 10 })
    editor.replaceGraph(next)
    expect([editor.undo.isBatching, editor.undo.undoLabel]).toEqual([false, step])
    drag.commit()

    editor.updateNodeWithUndo(layer.id, { x: 50 }, 'Move')
    expect(editor.undo.undoLabel).toBe('Move')
    editor.undoAction()
    expect([layer.x, editor.undo.undoLabel]).toEqual([10, step])
  })

  test('a section takes in the layers under it, in the same step', () => {
    const s = setStage({ dot: ['RECTANGLE', [120, 120, 20, 20]] })
    const { id } = draw(s, 'SECTION', [100, 100], [300, 300])
    const { editor, layer, page } = s
    expect(layer('dot').parentId).toBe(id)
    editor.undoAction()
    expect(layer('dot')).toMatchObject({ parentId: page, x: 120 })
    expect(editor.graph.getNode(id)).toBeUndefined()
    expect(editor.undo.canUndo).toBe(false)
    editor.redoAction()
    expect(layer('dot').parentId).toBe(id)
    expect(editor.graph.getNode(id)?.width).toBe(200)
  })
})

test('a click gives a frame a size, and a text the size of its letters, unless it was drawn', () => {
  const s = setStage()
  expect(draw(s, 'FRAME', [100, 100])).toMatchObject({ width: 100, height: 100 })
  expect(midway(s)).toEqual([false, false])
  expect(draw(s, 'TEXT', [500, 100])).toMatchObject({
    text: '',
    textAutoResize: 'WIDTH_AND_HEIGHT'
  })
  expect(midway(s)).toEqual([false, false])
  const drawn = { width: 200, height: 80, textAutoResize: 'NONE' }
  expect(draw(s, 'TEXT', [500, 500], [700, 580])).toMatchObject(drawn)
})
