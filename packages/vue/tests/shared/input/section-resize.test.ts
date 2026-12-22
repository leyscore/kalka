import { afterEach, expect, test } from 'bun:test'

import { applyResize, commitResizePreview, tryStartResize } from '#vue/shared/input/resize'

import { setStage, strikeStages } from './stage'

afterEach(strikeStages)

test('a section stretched over layers takes them in, and one undo reverts both', () => {
  const stage = setStage({
    section: ['SECTION', [0, 0, 100, 100]],
    inside: ['RECTANGLE', [150, 150, 40, 40]],
    outside: ['RECTANGLE', [240, 150, 40, 40]]
  })
  stage.select('section')
  const corner = tryStartResize(100, 100, stage.editor)
  if (!corner) throw new Error('The section has no handle at its corner')
  applyResize(corner, 250, 250, false, stage.editor)
  commitResizePreview(corner, stage.editor)
  expect(stage.outline()).toBe('section(inside) outside')

  stage.editor.undoAction()
  expect(stage.outline()).toBe('section inside outside')
  expect(stage.layer('section')).toMatchObject({ width: 100, height: 100 })
})
