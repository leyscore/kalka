import { afterEach, describe, expect, test } from 'bun:test'

import { panelOf } from '#vue-tests/controls/selection'
import { setStage, strikeStages, type Stage } from '#vue-tests/shared/input/stage'
import { effectScope } from 'vue'

import type { AxisSizingMode, SceneNode } from '@kalka/scene-graph'

import { useLayoutEdits } from '#vue/controls/layout/edits'
import { usePropScrub } from '#vue/controls/prop-scrub/use'

afterEach(strikeStages)

/** How a row sizes itself. */
const row = (primaryAxisSizing: AxisSizingMode): Partial<SceneNode> => ({
  layoutMode: 'HORIZONTAL',
  primaryAxisSizing,
  counterAxisSizing: 'FIXED'
})

const twoBoxes = () =>
  setStage({ left: ['RECTANGLE', [10, 0, 50, 50]], right: ['RECTANGLE', [30, 0, 50, 50]] })

/** Where the two boxes are, and whether there is something to undo. */
const state = (s: Stage) => ({
  x: [s.layer('left').x, s.layer('right').x],
  undo: s.editor.undo.canUndo
})

describe('a value scrubbed on several layers', () => {
  test('goes back to each one when it is canceled, and the scene is told once', () => {
    const s = twoBoxes()
    const layers = [s.layer('left'), s.layer('right')]
    const scrub = usePropScrub(s.editor)
    const version = s.editor.state.sceneVersion
    scrub.updateProp(layers, 'x', 50)
    expect(state(s)).toEqual({ x: [50, 50], undo: false })
    scrub.cancelProp(layers, 'x')
    expect(state(s)).toEqual({ x: [10, 30], undo: false })
    expect(s.editor.state.sceneVersion).toBe(version + 1)
  })

  test('is undone and redone at once', () => {
    const s = twoBoxes()
    const layers = [s.layer('left'), s.layer('right')]
    const scrub = usePropScrub(s.editor)
    scrub.updateProp(layers, 'x', 60)
    scrub.commitProp(layers, 'x', 60, 0)
    s.editor.undoAction()
    expect(state(s)).toEqual({ x: [10, 30], undo: false })
    s.editor.redoAction()
    expect(state(s).x).toEqual([60, 60])
  })
})

test('a scrub stays on the layer it began on, and ends with the panel', () => {
  const s = twoBoxes()
  const scope = effectScope()
  const scrub = scope.run(() => usePropScrub(s.editor))
  if (!scrub) throw new Error('The scope gave no scrub')
  const [left, right] = [[s.layer('left')], [s.layer('right')]]

  s.editor.select([s.id('left')])
  scrub.updateProp(left, 'x', 50)
  s.editor.select([s.id('right')])
  scrub.updateProp(right, 'x', 80)
  scrub.commitProp(right, 'x', 80, 30)
  expect(state(s)).toEqual({ x: [10, 30], undo: false })

  scrub.updateProp(right, 'x', 90)
  scope.stop()
  expect(state(s).x).toEqual([10, 30])
  expect(s.editor.isInteractiveEditing()).toBe(false)
})

describe('the width of a frame that hugs its layers', () => {
  function hugging() {
    const s = setStage({
      frame: ['FRAME', [0, 0, 100, 40], row('HUG'), { box: ['RECTANGLE', [0, 0, 100, 20]] }]
    })
    s.editor.runLayoutForNode(s.id('frame'))
    const edits = useLayoutEdits(s.editor, panelOf(s.editor, s.id('frame')).node)
    const frame = () => ({
      sizing: s.layer('frame').primaryAxisSizing,
      width: s.layer('frame').width,
      undo: s.editor.undo.canUndo
    })
    return { s, edits, frame, before: frame() }
  }

  test('fixes it while it is scrubbed, until that is canceled', () => {
    const { edits, frame, before } = hugging()
    edits.updateAxisSize('width', 200)
    expect(frame()).toEqual({ sizing: 'FIXED', width: 200, undo: false })
    edits.cancelPreview()
    expect(frame()).toEqual(before)
  })

  test('is undone with the way it is sized', () => {
    const { s, edits, frame, before } = hugging()
    edits.updateAxisSize('width', 200)
    edits.commitAxisSize('width', 200, before.width)
    s.editor.undoAction()
    expect(frame()).toEqual(before)
  })
})

test('a preview lays out the layers inside, and is announced only once it is kept', () => {
  const s = setStage({
    frame: [
      'FRAME',
      [0, 0, 200, 100],
      row('FIXED'),
      { filling: ['RECTANGLE', [0, 0, 100, 20], { layoutGrow: 1 }] }
    ]
  })
  const { editor } = s
  const widths = () => [s.layer('frame').width, s.layer('filling').width]
  editor.updateNode(s.id('frame'), { width: 200 })
  expect(widths()).toEqual([200, 200])

  const version = editor.state.sceneVersion
  const announced: string[] = []
  editor.onEditorEvent('node:updated', (id) => announced.push(id))
  const preview = editor.beginNodePreview('Resize')
  preview.update(s.id('frame'), { width: 320 })
  expect(widths()).toEqual([320, 320])
  expect([announced, editor.state.sceneVersion, editor.undo.canUndo]).toEqual([[], version, false])

  preview.commit()
  expect(announced).toContain(s.id('frame'))
  editor.undoAction()
  expect(widths()).toEqual([200, 200])
  expect(editor.undo.canUndo).toBe(false)
  editor.redoAction()
  expect(widths()).toEqual([320, 320])
})
