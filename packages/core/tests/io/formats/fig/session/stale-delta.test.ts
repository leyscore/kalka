import { expect, test } from 'bun:test'

import { manualPopulation } from '#core-tests/helpers/fig/population-worker'
import { add } from '#core-tests/helpers/sketch'

import { SceneGraph } from '@kalka/scene-graph'

function pageOfTwo() {
  const graph = new SceneGraph()
  const layers = [add(graph, 'RECTANGLE', 'Left'), add(graph, 'RECTANGLE', 'Right')]
  return { graph, page: graph.getPages()[0], layers, ...manualPopulation(graph) }
}

test('giving up on a page stops the worker, which is not asked again', async () => {
  const { page, client, worker } = pageOfTwo()
  const given = new AbortController()
  const loading = client.populate(page.id, given.signal)

  given.abort()

  await expect(loading).rejects.toThrow('Aborted')
  expect(worker.terminate).toHaveBeenCalled()
  expect(await client.populate(page.id)).toBeNull()
  client.terminate()
})

type Asked = ReturnType<typeof pageOfTwo>

test.each<[what: string, change: (asked: Asked) => void, ahead: number]>([
  ['after a layer was added', ({ graph }) => void add(graph, 'RECTANGLE', 'Own'), 0],
  [
    'after the layers were put in another order',
    ({ graph, page, layers }) => graph.insertChildAt(layers[1].id, page.id, 0),
    0
  ],
  ['for a later state of the document', () => undefined, 1]
])('an answer that comes %s changes nothing', async (_what, change, ahead) => {
  const asked = pageOfTwo()
  const { page, layers, client, answer } = asked
  try {
    const loading = client.populate(page.id)
    change(asked)
    const order = [...page.childIds]

    answer(
      {
        populated: true,
        delta: {
          created: [],
          updated: [[page.id, { childIds: [layers[0].id] }]],
          deleted: [],
          instanceIndex: [],
          populatedRootIds: [page.id]
        }
      },
      ahead
    )

    expect(await loading).toBeNull()
    expect(page.childIds).toEqual(order)
  } finally {
    client.terminate()
  }
})
