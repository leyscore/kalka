import { afterEach, expect, test } from 'bun:test'

import { setStage, strikeStages } from '#vue-tests/shared/input/stage'

import { useNodePreview } from '#vue/controls/node-preview/use'

afterEach(strikeStages)

test.each(['shown', 'kept'])('a change refused when it is %s leaves the next one free', (when) => {
  const s = setStage({ card: ['COMPONENT', [10, 0, 50, 50]], box: ['RECTANGLE', [20, 0, 50, 50]] })
  const { editor } = s
  const preview = useNodePreview(editor)
  const move = () => preview.update([s.id('card')], { x: 50 }, 'Move')
  if (when === 'kept') move()

  const identity = { libraryId: 'kit', assetKey: 'card', revisionId: 'first' }
  const librarySource = { identity, sourceNodeId: 'card', readOnly: true }
  editor.graph.updateNode(s.id('card'), { librarySource })
  expect(when === 'kept' ? preview.commit : move).toThrow('Edit the source library')
  expect(editor.isInteractiveEditing()).toBe(false)

  preview.update([s.id('box')], { x: 90 }, 'Move')
  preview.commit()
  expect(s.layer('box').x).toBe(90)
  editor.undoAction()
  expect(s.layer('box').x).toBe(20)
})
