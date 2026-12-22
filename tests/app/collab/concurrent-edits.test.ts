import { afterEach, describe, expect, test } from 'bun:test'

import { create, oneOf, real53, type PRNG } from 'lib0/prng'
import { TestConnector } from 'yjs/testHelper'

import type { SceneGraph } from '@kalka/scene-graph'

import { openSharedDocument, readOrderKey } from '@/app/collab/shared-tree/fields'

import { getNodeOrThrow } from '#tests/helpers/assert'
import { closePairs, openPair } from '#tests/helpers/collab/pair'
import { settleGraphSync } from '#tests/helpers/collab/synced-stores'

afterEach(closePairs)

type Edit = (graph: SceneGraph, page: string) => void
interface Meeting {
  /** The layers both begin with. */
  from: string
  ours: Edit
  theirs: Edit
  /** The layers both end with; one of these when the time they were drawn does not say. */
  to: string[]
}

const into =
  (...moves: [layer: string, parent: string][]): Edit =>
  (graph) => {
    for (const [layer, parent] of moves) graph.reparentNode(layer, parent)
  }
const addAt =
  (id: string, index: number): Edit =>
  (graph, page) => {
    graph.createNode('FRAME', page, { id })
    graph.reorderChild(id, page, index)
  }
const remove =
  (id: string): Edit =>
  (graph) =>
    graph.deleteNode(id)

const MEETINGS: Record<string, Meeting> = {
  'layers added to one page are both there': {
    from: 'a',
    ours: addAt('ours', 1),
    theirs: addAt('theirs', 1),
    to: ['a ours theirs', 'a theirs ours']
  },
  'layers put in the same gap stay in it': {
    from: 'a b',
    ours: addAt('ours', 1),
    theirs: addAt('theirs', 1),
    to: ['a ours theirs b', 'a theirs ours b']
  },
  'a layer deleted is gone, though it was changed too': {
    from: 'a b',
    ours: remove('a'),
    theirs: (graph) => graph.updateNode('a', { x: 20 }),
    to: ['b']
  },
  // The moves are as old as each other, so the IDs decide, the same way on both sides.
  'a layer moved to two places is in one of them': {
    from: 'a b x',
    ours: into(['x', 'a']),
    theirs: into(['x', 'b']),
    to: ['a b(x)']
  },
  'of two frames put in each other, one goes in the other': {
    from: 'a b',
    ours: into(['a', 'b']),
    theirs: into(['b', 'a']),
    to: ['b(a)']
  },
  'a longer loop is opened at the last move made': {
    from: 'a b c',
    ours: into(['a', 'b']),
    theirs: into(['b', 'c'], ['c', 'a']),
    to: ['c(b(a))']
  },
  'a layer put in a frame deleted meanwhile goes back where it was': {
    from: 'a(x) b',
    ours: into(['x', 'b']),
    theirs: remove('b'),
    to: ['a(x)']
  },
  'a layer drawn in a frame deleted meanwhile lands on its page': {
    from: 'a',
    ours: (graph) => void graph.createNode('FRAME', 'a', { id: 'x' }),
    theirs: remove('a'),
    to: ['x']
  }
}

describe('drawn at the same time, once together', () => {
  test.each(Object.entries(MEETINGS))('%s', async (_, { from, ours, theirs, to }) => {
    const pair = await openPair(from)
    await pair.apart(
      ({ graph }) => ours(graph, pair.page),
      ({ graph }) => theirs(graph, pair.page)
    )
    const layers = await pair.layers()
    expect(to).toContain(layers)
    // Layers in one gap have a key each, so that another can still go between them.
    const { nodes } = openSharedDocument(pair.hostDoc)
    const { childIds } = getNodeOrThrow(pair.host.graph, pair.page)
    const keys = childIds.map((id) => readOrderKey(nodes.get(id) ?? expect.unreachable()))
    expect(new Set(keys).size).toBe(childIds.length)
  })

  test('layers put in order twice have one order', async () => {
    const pair = await openPair('a b c d')
    await pair.apart(
      ({ graph }) => graph.reorderChild('d', pair.page, 0),
      ({ graph }) => {
        graph.reorderChild('a', pair.page, 3)
        graph.reorderChild('d', pair.page, 2)
      }
    )
    const layers = await pair.layers()
    expect(layers.split(' ').sort()).toEqual(['a', 'b', 'c', 'd'])
  })

  test('a layer dragged by both is in one place', async () => {
    const pair = await openPair('a')
    await pair.apart(
      ({ graph }) => graph.updateNode('a', { x: 10 }),
      ({ graph }) => graph.updateNode('a', { x: 20 })
    )
    const [ours, theirs] = [pair.host, pair.guest].map(({ graph }) => getNodeOrThrow(graph, 'a').x)
    expect([10, 20]).toContain(ours)
    expect(theirs).toBe(ours)
  })

  test('a frame kept out of a loop does not jump once the loop is gone', async () => {
    const pair = await openPair('a b')
    await pair.apart(
      ({ graph }) => graph.reparentNode('a', 'b'),
      ({ graph }) => graph.reparentNode('b', 'a')
    )
    expect(await pair.layers()).toBe('b(a)')
    // Were it to take back its own last move, b would now follow a.
    pair.host.graph.reparentNode('a', pair.page)
    expect(await pair.layers()).toBe('b a')
  })
})

/** What a person does next to the layers of a page, at random. */
function editAtRandom(random: PRNG, graph: SceneGraph, page: string, newId: () => string) {
  const layers = graph.flattenTree(page).map(({ node }) => node.id)
  const parents = [page, ...layers]
  const chance = real53(random)
  if (layers.length < 4 || chance < 0.25)
    graph.createNode('FRAME', oneOf(random, parents), { id: newId() })
  else if (chance < 0.3) graph.deleteNode(oneOf(random, layers))
  else if (chance < 0.65) graph.reparentNode(oneOf(random, layers), oneOf(random, parents))
  else {
    const { id, parentId } = getNodeOrThrow(graph, oneOf(random, layers))
    const { childIds } = getNodeOrThrow(graph, parentId ?? page)
    graph.reorderChild(id, parentId ?? page, Math.floor(real53(random) * childIds.length))
  }
}

test.each([11, 23, 37, 41, 59, 67, 73, 89])(
  'two who draw at random, their messages in any order, have the same layers (%d)',
  async (seed) => {
    const random = create(seed)
    const network = new TestConnector(create(seed))
    const docs = [network.createY(1), network.createY(2)] as const
    network.syncAll()
    const [hostDoc, peerDoc] = docs
    const pair = await openPair('', { hostDoc, peerDoc, connectImmediately: false })
    network.flushAllMessages()

    let drawn = 0
    const nextId = () => `layer-${++drawn}`
    for (let round = 0; round < 6; round++) {
      for (const doc of docs) doc.disconnect()
      for (let step = 0; step < 8; step++) {
        for (const { graph } of [pair.host, pair.guest]) {
          editAtRandom(random, graph, pair.page, nextId)
          await settleGraphSync()
        }
      }
      for (const doc of docs) doc.connect()
      while (network.flushRandomMessage()) await settleGraphSync()
      const layers = await pair.layers()
      // None is left out of the page, as the layers of a loop would be.
      const inOutline = layers.match(/[^\s()]+/g) ?? []
      const all = [...pair.guest.graph.getAllNodes()].map(({ id }) => id)
      expect(all.filter((id) => id.startsWith('layer-')).sort()).toEqual(inOutline.sort())
    }
  }
)
