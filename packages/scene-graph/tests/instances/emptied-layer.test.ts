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
