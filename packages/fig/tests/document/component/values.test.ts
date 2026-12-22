import { expect, test } from 'bun:test'

import { linkComponentPropertyValues } from '#fig/document/component/values'

import { SceneGraph } from '@kalka/scene-graph'

// A swap names a component by its id in the file, until that component has one in the document.
test('linking swaps to components does not write in the lists that other layers share', () => {
  const graph = new SceneGraph()
  const shared = () => ({
    componentPropertyDefinitions: [
      { id: 'swap', name: 'Icon', type: 'INSTANCE_SWAP' as const, defaultValue: '1:2' }
    ],
    componentPropertyAssignments: { swap: '1:2' }
  })
  const lists = shared()
  const [component, copy] = (['COMPONENT', 'FRAME'] as const).map((type) => {
    const node = graph.createNode(type, graph.getPages()[0].id)
    graph.setNodeFieldsRaw(node.id, lists)
    return node
  })
  expect(copy.componentPropertyAssignments).toBe(component.componentPropertyAssignments)

  linkComponentPropertyValues(graph, new Map([['1:2', 'linked']]), [copy])
  expect(copy).toMatchObject({
    componentPropertyDefinitions: [{ defaultValue: 'linked' }],
    componentPropertyAssignments: { swap: 'linked' }
  })
  expect(component).toMatchObject(shared())
  expect(lists).toEqual(shared())
})
