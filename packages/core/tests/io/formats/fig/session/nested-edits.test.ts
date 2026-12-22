import { expect, test } from 'bun:test'

import { draw, PagedFile } from '#core-tests/helpers/fig/file'
import { add } from '#core-tests/helpers/sketch'

test('an instance read later has what a component changes in another one inside it', async () => {
  const file = new PagedFile(
    await draw((graph) => {
      const icon = add(graph, 'COMPONENT', 'Icon')
      const button = add(graph, 'COMPONENT', 'Button')
      graph.createInstance(icon.id, button.id)
      graph.createInstance(button.id, graph.addPage('Screens').id)
    })
  )
  const { graph } = file
  const [icon, button] = file.load(0)
  graph.updateNode(icon.id, { opacity: 0.3 })
  graph.updateNode(graph.getChildren(button.id)[0].id, { opacity: 0.6 })

  const [placed] = file.load(1)
  expect(graph.getChildren(placed.id).map(({ opacity }) => opacity)).toEqual([0.6])
})
