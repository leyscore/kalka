import { describe, expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { guid } from '#fig-tests/helpers/guid'

import { createFigDocumentSession } from '@kalka/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { SceneGraph } from '@kalka/scene-graph'

/**
 * One page of five frames, saved out of order. The fourth frame places a component the second
 * frame defines, and the last a component that lives on another page.
 */
function records(): NodeChange[] {
  const frame = (id: number, position: string, name: string): NodeChange => ({
    guid: guid(id),
    type: 'FRAME',
    name,
    parentIndex: { guid: guid(2), position }
  })
  const text = (id: number, parent: number, characters: string): NodeChange => ({
    guid: guid(id),
    type: 'TEXT',
    parentIndex: { guid: guid(parent), position: '!' },
    textData: { characters }
  })
  return [
    { guid: guid(1), type: 'DOCUMENT' },
    {
      guid: guid(2),
      type: 'CANVAS',
      name: 'Design',
      parentIndex: { guid: guid(1), position: '!' }
    },
    {
      guid: guid(3),
      type: 'CANVAS',
      name: 'Library',
      parentIndex: { guid: guid(1), position: '"' }
    },
    frame(10, '"', 'Second'),
    frame(11, '!', 'First'),
    {
      guid: guid(20),
      type: 'SYMBOL',
      name: 'Card',
      parentIndex: { guid: guid(10), position: '!' }
    },
    text(21, 20, 'Card'),
    frame(12, '#', 'Third'),
    text(22, 12, 'Third'),
    frame(13, '$', 'Fourth'),
    {
      guid: guid(23),
      type: 'INSTANCE',
      parentIndex: { guid: guid(13), position: '!' },
      symbolData: { symbolID: guid(20) }
    },
    frame(14, '%', 'Fifth'),
    {
      guid: guid(24),
      type: 'INSTANCE',
      parentIndex: { guid: guid(14), position: '!' },
      symbolData: { symbolID: guid(30) }
    },
    {
      guid: guid(30),
      type: 'SYMBOL',
      name: 'Badge',
      parentIndex: { guid: guid(3), position: '!' }
    },
    text(31, 30, 'Badge')
  ]
}

/** Every layer's place, kind and text, by its id, plus each parent's order. */
function shape(graph: SceneGraph): unknown {
  return [...graph.nodeEntries()]
    .map(([id, node]) => [id, node.type, node.name, node.text, node.parentId, node.childIds])
    .toSorted((left, right) => String(left[0]).localeCompare(String(right[0])))
}

describe('loading a page a few top-level layers at a time', () => {
  test('lists the top-level layers in saved order', async () => {
    const session = createFigDocumentSession(await figArchiveOf(records()))

    expect(session.topLevelIds('1:2')).toEqual(['1:11', '1:10', '1:12', '1:13', '1:14'])
  })

  test('builds the same page as loading it whole, in any order of steps', async () => {
    const bytes = await figArchiveOf(records())
    const whole = createFigDocumentSession(bytes)
    whole.loadPage('1:2')
    const stepped = createFigDocumentSession(bytes)

    // An instance first, before the frame that defines its component, then the rest.
    stepped.loadLayers('1:2', ['1:13'])
    expect(stepped.pendingLayerIds('1:2')).toEqual(['1:11', '1:10', '1:12', '1:14'])
    stepped.loadLayers('1:2', ['1:14', '1:11'])
    expect(stepped.loadedPageIds.has('1:2')).toBe(false)
    stepped.loadPage('1:2')

    expect(stepped.loadedPageIds.has('1:2')).toBe(true)
    expect(stepped.pendingLayerIds('1:2')).toEqual([])
    expect(shape(stepped.graph)).toEqual(shape(whole.graph))
  })

  test('counts the page loaded once its last layer is', async () => {
    const session = createFigDocumentSession(await figArchiveOf(records()))

    session.loadLayers('1:2', ['1:11', '1:10', '1:12'])
    session.loadLayers('1:2', ['1:13', '1:14'])

    expect(session.loadedPageIds.has('1:2')).toBe(true)
  })

  test('a resumed session goes on with the layers not loaded yet', async () => {
    const bytes = await figArchiveOf(records())
    const whole = createFigDocumentSession(bytes)
    whole.loadPage('1:2')
    const first = createFigDocumentSession(bytes)
    first.loadLayers('1:2', ['1:11', '1:13'])

    const resumed = createFigDocumentSession(
      bytes,
      {},
      {
        graph: first.graph,
        checkpoint: first.checkpoint()
      }
    )
    expect(resumed.pendingLayerIds('1:2')).toEqual(['1:10', '1:12', '1:14'])
    resumed.loadPage('1:2')

    expect(shape(resumed.graph)).toEqual(shape(whole.graph))
  })

  test('refuses a layer that is not at the top of the page', async () => {
    const session = createFigDocumentSession(await figArchiveOf(records()))

    // Unknown or nested layers are ignored rather than loaded out of their frame.
    session.loadLayers('1:2', ['1:22', '9:9'])

    expect(session.graph.getNode('1:22')).toBeUndefined()
    expect(session.pendingLayerIds('1:2')).toHaveLength(5)
  })
})
