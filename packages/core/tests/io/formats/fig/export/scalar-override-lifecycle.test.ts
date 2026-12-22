import { expect, test } from 'bun:test'

import { at, instanceRecord, record } from '#core-tests/helpers/fig/records'

import { materializeDocument } from '@kalka/fig'
import type { SceneGraph } from '@kalka/scene-graph'

import { named, reopen } from '../roundtrip/reopen'

test('what an instance changes in a layer stays when it follows its component, and saved', async () => {
  const changed = { name: 'Custom', fontSize: 24, opacity: 0.5 }
  const label = { name: 'Label', fontSize: 12, opacity: 1, textData: { characters: 'Label' } }
  const { graph } = materializeDocument([
    record(1, 'DOCUMENT'),
    record(2, 'CANVAS', {}, 1),
    record(3, 'SYMBOL', { name: 'Button' }, 2),
    record(4, 'TEXT', label, 3),
    {
      ...instanceRecord(5, 3, { symbolOverrides: [{ guidPath: at(4), ...changed }] }, 2),
      name: 'Placed'
    }
  ])
  const labelIn = (document: SceneGraph) => document.getChildren(named(document, 'Placed').id)[0]
  expect(labelIn(graph)).toMatchObject(changed)

  graph.syncInstances(named(graph, 'Button').id)
  expect(labelIn(graph)).toMatchObject(changed)

  graph.updateNode(named(graph, 'Placed').id, { x: 1 })
  expect(labelIn(await reopen(graph))).toMatchObject(changed)
})
