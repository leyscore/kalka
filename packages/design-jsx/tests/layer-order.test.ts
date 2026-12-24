import { expect, test } from 'bun:test'

import { selectionToJSX, selectionToJSXWithLayers } from '#design-jsx/index'

import { SceneGraph } from '@kalka/scene-graph'

import { draw } from './helpers/jsx'

test('JSX comes with the layer of each element, in the order they are opened', () => {
  const graph = new SceneGraph()
  const selection = [
    draw(graph, [
      'FRAME',
      { name: 'Menu' },
      ['TEXT', { name: 'Heading', text: 'File' }],
      // It is not seen on the canvas, but it is written.
      ['RECTANGLE', { name: 'Divider', visible: false }],
      ['FRAME', { name: 'Entry' }, ['ELLIPSE', { name: 'Bullet' }]]
    ]),
    draw(graph, ['FRAME', { name: 'Shortcut' }])
  ].map(({ id }) => id)
  const { code, layerIds } = selectionToJSXWithLayers(selection, graph)
  const names = layerIds.map((id) => graph.getNode(id)?.name)

  expect(names).toEqual(['Menu', 'Heading', 'Divider', 'Entry', 'Bullet', 'Shortcut'])
  expect([...code.matchAll(/ name="(\w+)"/g)].map(([, name]) => name)).toEqual(names as string[])
  expect(code).toBe(selectionToJSX(selection, graph))
})
