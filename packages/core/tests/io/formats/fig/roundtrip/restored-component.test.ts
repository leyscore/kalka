import { expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@kalka/core'
import { createEditor } from '@kalka/core/editor'
import type { SceneGraph } from '@kalka/scene-graph'

/** What the instances on the page hold, as `type name -> main component`. */
const shownIn = (graph: SceneGraph) =>
  graph
    .getChildren(graph.getPages()[0].id)
    .filter(({ type }) => type === 'INSTANCE')
    .flatMap(({ id }) => graph.getChildren(id))
    .map(
      ({ type, name, componentId }) =>
        `${type} ${name} -> ${graph.getNode(componentId ?? '')?.name}`
    )

test('instances inside other instances show the main component made again for them', async () => {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const button = graph.createNode('COMPONENT', page, { name: 'Button', width: 80, height: 30 })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 200, height: 100 })
  graph.createInstance(button.id, card.id)
  const cards = [0, 1].map(() => graph.createInstance(card.id, page))
  graph.deleteNode(button.id)
  graph.deleteNode(card.id)

  editor.select([cards[0]?.childIds[0] ?? ''])
  editor.restoreMainComponent()
  const shown = ['INSTANCE Button -> Button', 'INSTANCE Button -> Button']
  expect(shownIn(graph)).toEqual(shown)

  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  expect(shownIn(reopened)).toEqual(shown)
})
