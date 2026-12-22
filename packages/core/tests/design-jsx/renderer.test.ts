import { expect, test } from 'bun:test'

import { renderTree } from '@kalka/core/design-jsx'
import { Frame, Text } from '@kalka/design-jsx'
import { SceneGraph } from '@kalka/scene-graph'

test('whoever renders elements is told the layer that each became, the inner ones first', async () => {
  const graph = new SceneGraph()
  const words = { ...Text({ name: 'Greeting', children: 'Hello' }), source: { line: 7 } }
  const card = { ...Frame({ name: 'Card' }), children: [words], source: { line: 6 } }
  const told: Record<number, string> = {}
  const order: string[] = []
  const { id } = await renderTree(graph, card, {
    onNode({ source }, { name }) {
      order.push(name)
      told[source?.line ?? 0] = name
    }
  })
  expect(graph.getNode(id)?.name).toBe('Card')
  expect(order).toEqual(['Greeting', 'Card'])
  expect(told).toEqual({ 6: 'Card', 7: 'Greeting' })
})
