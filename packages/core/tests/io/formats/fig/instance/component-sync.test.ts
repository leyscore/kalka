import { describe, expect, test } from 'bun:test'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { instanceRecord, record } from '#core-tests/helpers/fig/records'
import { add } from '#core-tests/helpers/sketch'

import { FigmaAPI } from '@kalka/core'
import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { initCodec } from '@kalka/core/kiwi'
import { interpretInstance, materializeInstance } from '@kalka/fig/instance-overrides'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

/**
 * Places the instance that is the last of the records, whose component has one layer, and gives
 * the copy of that layer in it.
 */
function place(
  graph: SceneGraph,
  records: NodeChange[],
  components: Record<string, SceneNode>,
  layer: SceneNode
) {
  const read = interpretInstance(records, `1:${records.length}`)
  const ids = Object.entries(components).map(([id, node]): [string, string] => [id, node.id])
  const { root } = materializeInstance(graph, graph.getPages()[0].id, read, new Map(ids), {
    sourceChildren: new Map([[read.children[0], layer.id]])
  })
  return { root, copy: graph.getChildren(root.id)[0] }
}

describe('an instance inside a placed one', () => {
  const RECORDS = [
    record(1, 'SYMBOL'),
    record(2, 'SYMBOL'),
    instanceRecord(3, 2, {}, 1),
    instanceRecord(4, 1)
  ]

  function drawCard() {
    const graph = new SceneGraph()
    const card = add(graph, 'COMPONENT', 'Card')
    const icon = add(graph, 'COMPONENT', 'Icon')
    add(graph, 'TEXT', 'Glyph', { text: 'Original' }, icon)
    const layer = graph.createInstance(icon.id, card.id)
    if (!layer) throw new Error('No instance')
    return { graph, card, icon, layer }
  }

  test('follows the layer that it copies in the component', () => {
    const { graph, card, icon, layer } = drawCard()
    const { root, copy } = place(graph, RECORDS, { '1:1': card, '1:2': icon }, layer)
    expect(copy.componentId).toBe(icon.id)

    graph.updateNode(layer.id, { opacity: 0.5 })
    graph.syncInstances(card.id)
    expect(graph.getChildren(root.id)).toEqual([copy])
    expect(copy.opacity).toBe(0.5)
  })

  test('has no layers of the component it was swapped from', () => {
    const { graph, card, layer } = drawCard()
    const other = add(graph, 'COMPONENT', 'Empty icon')
    const { root, copy } = place(graph, RECORDS, { '1:1': card, '1:2': other }, layer)

    graph.syncInstances(card.id)
    expect(graph.getChildren(root.id)).toEqual([copy])
    expect(copy.componentId).toBe(other.id)
    expect(graph.getChildren(copy.id)).toEqual([])
  })
})

test('text edited in one placed instance stays while the others follow the component', async () => {
  const graph = new SceneGraph()
  const component = add(graph, 'COMPONENT', 'Button')
  const label = add(graph, 'TEXT', 'Label', { text: 'Default' }, component)
  const records = [
    record(1, 'SYMBOL'),
    record(2, 'TEXT', { textData: { characters: 'Default' } }, 1),
    instanceRecord(3, 1)
  ]
  const [edited, following] = [1, 2].map(() => place(graph, records, { '1:1': component }, label))

  const api = new FigmaAPI(graph)
  api.wrapNode(edited.copy.id).characters = 'Mine'
  api.wrapNode(label.id).characters = 'Changed'
  graph.syncInstances(component.id)
  const texts = (document: SceneGraph, instances: SceneNode[]) =>
    instances.map(({ id }) => document.getChildren(id).map(({ text }) => text))
  expect(texts(graph, [edited.root, following.root])).toEqual([['Mine'], ['Changed']])

  await initCodec()
  const reopened = await parseFigFile(bufferOf(await exportFigFile(graph)))
  const saved = [...reopened.getAllNodes()].filter(({ type }) => type === 'INSTANCE')
  expect(texts(reopened, saved)).toEqual([['Mine'], ['Changed']])
})
