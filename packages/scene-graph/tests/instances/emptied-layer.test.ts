import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

function cardWithCopy() {
  const graph = new SceneGraph()
  const page = graph.addPage('Page')
  const component = graph.createNode('COMPONENT', page.id, { name: 'Card' })
  const body = graph.createNode('FRAME', component.id, { name: 'Body' })
  const title = graph.createNode('TEXT', body.id, { name: 'Title', text: 'Hello' })
  const instance = graph.createInstance(component.id, page.id)
  if (!instance) throw new Error('No instance')
  const copyOfBody = () => graph.getChildren(instance.id)[0]
  return { graph, component, body, title, copyOfBody }
}

describe('a component frame emptied of its layers', () => {
  test('loses its last layer in the instances too', () => {
    const { graph, component, title, copyOfBody } = cardWithCopy()
    expect(copyOfBody().childIds).toHaveLength(1)

    graph.deleteNode(title.id)
    graph.syncInstances(component.id)

    expect(copyOfBody().childIds).toEqual([])
  })

  test('gives its last layer back as it was once the deletion is undone', () => {
    const { graph, component, body, title, copyOfBody } = cardWithCopy()
    const copyId = copyOfBody().childIds[0]
    const { id, type, parentId: _parentId, childIds: _childIds, ...props } = structuredClone(title)

    graph.deleteNode(title.id)
    graph.syncInstances(component.id)
    graph.createNodeWithId(id, type, body.id, props)
    graph.syncInstances(component.id)

    expect(copyOfBody().childIds).toEqual([copyId])
  })
})

describe('a component emptied of its layers inside other components', () => {
  /** Button in Card in Panel, each shown by an instance on the page. */
  function nested() {
    const graph = new SceneGraph()
    const page = graph.addPage('Page')
    const button = graph.createNode('COMPONENT', page.id, { name: 'Button' })
    const label = graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
    const card = graph.createNode('COMPONENT', page.id, { name: 'Card' })
    graph.createInstance(button.id, card.id)
    const panel = graph.createNode('COMPONENT', page.id, { name: 'Panel' })
    graph.createInstance(card.id, panel.id)
    const shown = [card, panel].map(({ id }) => graph.createInstance(id, page.id)?.id ?? '')
    const sync = () => graph.syncInstancesTogether([button.id, card.id, panel.id])
    const textsIn = (id: string): number =>
      graph
        .getChildren(id)
        .reduce(
          (total, { id: child, type }) => total + textsIn(child) + (type === 'TEXT' ? 1 : 0),
          0
        )
    const labels = () => shown.map(textsIn)
    return { graph, button, label, sync, labels }
  }

  test('loses its last layer at every level, and gets it back', () => {
    const { graph, button, label, sync, labels } = nested()
    const { id, type, parentId: _parentId, childIds: _childIds, ...props } = structuredClone(label)
    expect(labels()).toEqual([1, 1])
    graph.deleteNode(id)
    sync()
    expect(labels()).toEqual([0, 0])
    graph.createNodeWithId(id, type, button.id, props)
    sync()
    expect(labels()).toEqual([1, 1])
  })
})
