import { expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@kalka/core'
import { createEditor } from '@kalka/core/editor'
import type { NodeType, SceneGraph } from '@kalka/scene-graph'

/** Two instances of a deleted component with a slot, the first one filled with a layer more. */
function filledSlot() {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 200, height: 100 })
  const body = graph.createNode('FRAME', card.id, { name: 'Body', width: 100, height: 50 })
  graph.createNode('RECTANGLE', body.id, { name: 'Default' })
  editor.convertToSlot(body.id)
  const instances = [0, 1].map(
    () => graph.createInstance(card.id, page, { name: 'Used' })?.id ?? ''
  )
  editor.createShape('ELLIPSE', 0, 0, 10, 10, graph.getNode(instances[0])?.childIds[0])
  graph.deleteNode(card.id)
  return { editor, graph, instances }
}

/** The names of the layers in the slot of each instance on the first page. */
const slots = (graph: SceneGraph) =>
  graph
    .getChildren(graph.getPages()[0].id)
    .filter(({ type }) => type === 'INSTANCE')
    .map(({ childIds }) => graph.getChildren(childIds[0]).map(({ type }) => type))

const FILLED: NodeType[] = ['RECTANGLE', 'ELLIPSE']
const CASES: Array<[string, number, NodeType[][]]> = [
  ['one that filled the slot', 0, [FILLED, FILLED]],
  ['another one', 1, [FILLED, ['RECTANGLE']]]
]

test.each(CASES)('a component restored from %s has its slot again', async (_, from, shown) => {
  const { editor, graph, instances } = filledSlot()
  editor.select([instances[from]])
  editor.restoreMainComponent()

  const component = graph.nodesOfType('COMPONENT')[0]
  expect(component.componentPropertyDefinitions).toMatchObject([{ name: 'Body', type: 'SLOT' }])
  expect(slots(graph)).toEqual(shown)

  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  expect(slots(reopened)).toEqual(shown)
})
