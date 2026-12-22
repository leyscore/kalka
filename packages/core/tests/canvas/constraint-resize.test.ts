import { expect, test } from 'bun:test'

import { expectDrawnAsInFigma } from '#core-tests/helpers/canvas/exported'
import { absoluteConstraintRecords } from '#core-tests/helpers/fig/absolute-constraints'

import { materializeDocument } from '@kalka/fig'

test('a pinned layer is where Figma puts it in an instance larger than its component', async () => {
  const { graph } = materializeDocument(absoluteConstraintRecords())
  const instance = [...graph.getAllNodes()].find(({ type }) => type === 'INSTANCE')
  if (!instance) throw new Error('The file has no instance')
  expect(await expectDrawnAsInFigma(graph, instance, 'absolute-constraint-figma.png')).toEqual([
    200, 120
  ])
})
