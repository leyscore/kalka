import { expect, mock, test } from 'bun:test'

import { at, box, stage } from '#core-tests/helpers/stage'

import { runMovedLayout } from '#core/editor/moved-layout'

test('lays out again what a layer moved in a frame, and nothing for a screen of the page', () => {
  const { editor, layer } = stage([box('Screen', at(0, 0)), box('Frame', at(300, 0))])
  const inside = editor.graph.createNode('RECTANGLE', layer('Frame').id, { name: 'Inside' })
  const runLayoutForNode = mock((id: string) => id)
  const ctx = { graph: editor.graph, runLayoutForNode: (id: string) => void runLayoutForNode(id) }

  runMovedLayout(ctx, layer('Screen').id)
  expect(runLayoutForNode).not.toHaveBeenCalled()

  runMovedLayout(ctx, inside.id)
  expect(runLayoutForNode.mock.calls).toEqual([[inside.id]])
})
