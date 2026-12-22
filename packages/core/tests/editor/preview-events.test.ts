import { expect, test } from 'bun:test'

import { box, stage } from '#core-tests/helpers/stage'

import type { Editor } from '@kalka/core/editor'

const versions = ({ state }: Editor) => [state.sceneVersion, state.renderVersion]

test('turning a layer is shown before it is done, and stopping can be asked for again', () => {
  const { editor, id, layer } = stage([box('A', { rotation: 10 })])
  const [scene] = versions(editor)
  const angles: (number | undefined)[] = []
  editor.onEditorEvent('rotation:preview-changed', (preview) => {
    expect(editor.state.rotationPreview).toBe(preview)
    angles.push(preview?.angle)
    if (!preview) editor.setRotationPreview(null)
  })
  for (const preview of [{ nodeId: id('A'), angle: 40 }, null, null])
    editor.setRotationPreview(preview)
  expect(angles).toEqual([40, undefined])
  expect([layer('A').rotation, versions(editor)[0]]).toEqual([10, scene])
})

test('a previewed change is told as one, once, and does not count as a change', () => {
  const { editor, id } = stage([box('A', { width: 10 })])
  const before = versions(editor)
  const told: unknown[] = []
  editor.onEditorEvent('node:previewUpdated', (layer, { width }) => {
    told.push([layer, width])
  })
  editor.onEditorEvent('node:updated', (layer) => {
    told.push(`${layer} was changed`)
  })
  const preview = () => editor.graph.updateNodePreview(id('A'), { width: 20 })
  preview()
  expect(versions(editor)).toEqual(before)
  preview()
  editor.pan(5, 10)
  expect(told).toEqual([[id('A'), 20]])
  expect(versions(editor)[0]).toBe(before[0])
})
