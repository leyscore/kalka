import { expect, test } from 'bun:test'

import { draw, PagedFile } from '#core-tests/helpers/fig/file'
import { add } from '#core-tests/helpers/sketch'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

type Edit = (graph: SceneGraph, component: SceneNode) => void

const edits: [what: string, edit: Edit, component: string[]][] = [
  ['removed', (graph, { childIds }) => graph.deleteNode(childIds[0]), ['B']],
  ['moved', (graph, { id, childIds }) => graph.insertChildAt(childIds[1], id, 0), ['B', 'A']],
  ['added', (graph, component) => void add(graph, 'ELLIPSE', 'C', {}, component), ['A', 'B', 'C']]
]

test.each(edits)(
  'a layer %s in a component stays so when a page is read later',
  async (what, edit, layers) => {
    const file = new PagedFile(
      await draw((graph) => {
        const component = add(graph, 'COMPONENT', 'Component')
        for (const name of ['A', 'B']) add(graph, 'RECTANGLE', name, {}, component)
        graph.createInstance(component.id, graph.addPage('Second').id)
      })
    )
    const namesIn = ({ id }: SceneNode) => file.graph.getChildren(id).map(({ name }) => name)
    const [component] = file.load(0)
    edit(file.graph, component)
    expect(namesIn(component)).toEqual(layers)

    const [placed] = file.load(1)
    expect(file.session.loadedPageIds.has(file.session.pages[1].id)).toBe(true)
    expect(file.all('COMPONENT').map(namesIn)).toEqual([layers])
    if (what === 'added') expect(namesIn(placed)).toEqual(layers)
  }
)
