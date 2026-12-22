import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'

import { manualPopulation, nothingNew } from '#core-tests/helpers/fig/population-worker'
import { add } from '#core-tests/helpers/sketch'

import { SceneGraph } from '@kalka/scene-graph'

const progress = { type: 'population-progress' } as const

beforeEach(() => void jest.useFakeTimers())
afterEach(() => void jest.useRealTimers())

/** A document whose page is being loaded by a worker. */
function loadingPage() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const worker = manualPopulation(graph)
  return { ...worker, graph, pageId, loading: worker.client.populate(pageId) }
}

describe('a page load', () => {
  test('may take long, as long as the worker says that it is still at it', async () => {
    const { client, stop, answer, loading } = loadingPage()
    for (let second = 0; second < 90; second++) {
      jest.advanceTimersByTime(1000)
      answer(progress)
    }
    expect(stop).not.toHaveBeenCalled()
    answer(nothingNew)
    expect(await loading).toBe(true)
    client.terminate()
  })

  test('is left to the app 30 seconds after the worker was last heard of', async () => {
    const { stop, answer, loading } = loadingPage()
    jest.advanceTimersByTime(10_000)
    answer(progress)
    jest.advanceTimersByTime(29_999)
    expect(stop).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(await loading).toBeNull()
  })

  test('that fails is left to the app, while the worker keeps the file', async () => {
    const { sent, stop, answer, loading } = loadingPage()
    answer({ type: 'population-error', error: 'No such page' })
    expect(await loading).toBeNull()
    expect(sent.at(-1)).toEqual({ type: 'retire' })
    expect(stop).not.toHaveBeenCalled()
  })

  test('ends at once with an edit, which makes what the worker reads useless', async () => {
    const { graph, answer, loading } = loadingPage()
    answer(progress)
    add(graph, 'RECTANGLE', 'Own')
    answer(progress)
    expect(await loading).toBeNull()
  })
})

test('the worker drops what it read of the pages after an edit, and keeps the file', async () => {
  const { client, graph, pageId, sent, stop, answer, loading } = loadingPage()
  answer(nothingNew)
  await loading
  for (const name of ['One', 'Two']) add(graph, 'RECTANGLE', name)
  expect(sent.map(({ type }) => type)).toEqual(['populate', 'retire'])
  expect(stop).not.toHaveBeenCalled()
  expect(await client.populate(pageId)).toBeNull()
})
