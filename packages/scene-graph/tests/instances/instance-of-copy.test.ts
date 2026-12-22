import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

/** A Card component that holds a Badge component, an instance of Card, and a Button. */
function setup() {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const card = graph.createNode('COMPONENT', page.id, { name: 'Card' })
  const badge = graph.createNode('COMPONENT', card.id, { name: 'Badge' })
  graph.createNode('TEXT', badge.id, { name: 'Label', text: 'New' })
  const button = graph.createNode('COMPONENT', page.id, { name: 'Button' })
  const copy = graph.createInstance(card.id, page.id)?.childIds[0] ?? ''
  return { graph, page, card, badge, button, copy }
}

describe('the copy of a component an instance holds', () => {
  test('gives instances of the component itself', () => {
    const { graph, page, badge, copy } = setup()
    expect(copy).not.toBe(badge.id)
    const made = graph.createInstance(copy, page.id)
    expect(made?.componentId).toBe(badge.id)
    expect(graph.getChildren(made?.id ?? '').map((child) => child.componentId)).toEqual(
      badge.childIds
    )
  })

  test('swaps an instance to the component itself', () => {
    const { graph, page, badge, button, copy } = setup()
    const made = graph.createInstance(button.id, page.id)
    graph.swapInstanceComponent(made?.id ?? '', copy)
    expect(graph.getNode(made?.id ?? '')?.componentId).toBe(badge.id)
  })

  test('cannot put the component into itself', () => {
    const { graph, badge, copy } = setup()
    expect(graph.createInstance(copy, badge.id)).toBeNull()
  })

  test('is a component of its own once the instance is detached', () => {
    const { graph, page, copy } = setup()
    graph.detachInstance(graph.getNode(copy)?.parentId ?? '')
    expect(graph.createInstance(copy, page.id)?.componentId).toBe(copy)
  })
})
