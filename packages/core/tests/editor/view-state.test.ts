import { expect, test } from 'bun:test'

import {
  copyEditorViewState,
  createDefaultEditorState,
  createDefaultEditorViewState,
  pickEditorViewState
} from '@kalka/core/editor'

test('a new editor starts with the view a canvas starts with, and what all canvases share', () => {
  const state = createDefaultEditorState('page')
  expect(state).toMatchObject({ activeTool: 'SELECT', documentName: 'Untitled' })
  expect(pickEditorViewState(state)).toEqual(createDefaultEditorViewState('page'))
})

test('a second canvas of the same page changes its own view only', () => {
  const state = createDefaultEditorState('page')
  state.selectedIds = new Set(['layer'])
  state.snapGuides = [{ axis: 'x', position: 10, from: 0, to: 20 }]
  const view = pickEditorViewState(state)
  const before = structuredClone(view)
  const second = copyEditorViewState(view)
  expect(second).toEqual(before)

  second.selectedIds.add('other')
  second.snapGuides.length = 0
  second.pageColor.r = 0.5
  second.navigation.phase = 'zoom'
  expect(view).toEqual(before)
})
