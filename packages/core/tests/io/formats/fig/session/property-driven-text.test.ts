import { expect, test } from 'bun:test'

import { bufferOf, draw, PagedFile } from '#core-tests/helpers/fig/file'
import { add } from '#core-tests/helpers/sketch'

import { materializeFigArchive } from '@kalka/fig'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

const [LABEL, BADGE, ICON] = ['207:1', '207:2', '207:3']

/**
 * A component whose text, badge and icon are properties, and on the next page an instance of it
 * that sets all three.
 */
const drawItem = () =>
  draw((graph) => {
    const [home, star] = ['Home', 'Star'].map((name) => add(graph, 'COMPONENT', name))
    const item = add(graph, 'COMPONENT', 'Item', {
      componentPropertyDefinitions: [
        { id: LABEL, name: 'Label', type: 'TEXT', defaultValue: 'Default' },
        { id: BADGE, name: 'Badge', type: 'BOOLEAN', defaultValue: 'true' },
        { id: ICON, name: 'Icon', type: 'INSTANCE_SWAP', defaultValue: home.id }
      ]
    })
    const setBy = (
      propertyId: string,
      field: SceneNode['componentPropertyReferences'][number]['field']
    ) => ({ componentPropertyReferences: [{ propertyId, field }] })
    add(graph, 'TEXT', 'Label', { text: 'Default', ...setBy(LABEL, 'TEXT') }, item)
    add(graph, 'RECTANGLE', 'Badge', setBy(BADGE, 'VISIBLE'), item)
    graph.createInstance(home.id, item.id, { name: 'Icon', ...setBy(ICON, 'INSTANCE_SWAP') })
    graph.createInstance(item.id, graph.addPage('Screens').id, {
      componentPropertyAssignments: { [LABEL]: 'Set here', [BADGE]: 'false', [ICON]: star.id }
    })
  })

function expectAsSet(graph: SceneGraph) {
  const [placed] = graph.getChildren(graph.getPages()[1].id)
  const layers = graph.getChildren(placed.id)
  const ofType = (type: SceneNode['type']) => layers.find((layer) => layer.type === type)
  expect(layers).toHaveLength(3)
  expect(ofType('TEXT')?.text).toBe('Set here')
  expect(ofType('RECTANGLE')?.visible).toBe(false)
  expect(graph.getNode(ofType('INSTANCE')?.componentId ?? '')?.name).toBe('Star')
}

// The page of the component comes with it, and placing that once set the instance back.
test('an instance is as its properties say when its page alone is read', async () => {
  const file = new PagedFile(await drawItem())
  file.load(1)
  expectAsSet(file.graph)
})

test('an instance is as its properties say when the whole file is read', async () => {
  expectAsSet(materializeFigArchive(bufferOf(await drawItem())).graph)
})
