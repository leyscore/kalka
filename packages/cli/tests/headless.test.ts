import { expect, test } from 'bun:test'

import { openTerminal } from '#cli-tests/helpers/terminal'

import { loadDocument, prepareDocumentForRPC } from '#cli/headless'

const kalka = openTerminal()

/** A file with an instance of the same button on both of its pages. */
const drawButtons = () =>
  kalka.document('buttons.fig', (graph, first) => {
    const size = { width: 100, height: 40 }
    graph.updateNode(first, { name: 'Page 1' })
    const button = graph.createNode('COMPONENT', first, { name: 'Button', ...size })
    graph.createNode('RECTANGLE', button.id, { name: 'Background', ...size })
    for (const page of [first, graph.addPage('Page 2').id])
      graph.createNode('INSTANCE', page, { componentId: button.id, ...size })
  })

test.each([
  ['the first page alone until a command needs another', 'pages', {}, false],
  ['the page whose tree is read', 'tree', { page: 'Page 2' }, true],
  ['every page to search the document', 'find', {}, true]
])('a .fig loads %s', async (_what, command, request, second) => {
  const graph = await loadDocument(await drawButtons())
  /** Whether each page holds its instance, with the layers inside. */
  const loaded = () =>
    graph.getPages().map(({ id }) => {
      const instance = graph.getChildren(id).find(({ type }) => type === 'INSTANCE')
      return instance !== undefined && graph.getChildren(instance.id).length === 1
    })
  expect(loaded()).toEqual([true, false])
  prepareDocumentForRPC(graph, command, request)
  expect(loaded()).toEqual([true, second])
})
