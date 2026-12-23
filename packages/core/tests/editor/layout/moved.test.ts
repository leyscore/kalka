import { expect, mock, test } from 'bun:test'

import { at, box, stage } from '#core-tests/helpers/stage'

import { runMovedLayout } from '#core/editor/moved-layout'
import type { EditorContext } from '#core/editor/types'

test('lays out again what a layer moved in a frame, and nothing for a screen of the page', () => {
  const { editor, layer } = stage([box('Screen', at(0, 0)), box('Frame', at(300, 0))])
  const inside = editor.graph.createNode('RECTANGLE', layer('Frame').id, { name: 'Inside' })
  const runLayoutForNode = mock((_id: string) => {})
  const ctx = { graph: editor.graph, runLayoutForNode } as unknown as EditorContext

  runMovedLayout(ctx, layer('Screen').id)
  expect(runLayoutForNode).not.toHaveBeenCalled()

  runMovedLayout(ctx, inside.id)
  expect(runLayoutForNode.mock.calls).toEqual([[inside.id]])
})
