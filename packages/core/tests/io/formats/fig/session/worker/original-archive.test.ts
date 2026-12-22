import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'

import { bufferOf, draw, recordsIn } from '#core-tests/helpers/fig/file'
import { add } from '#core-tests/helpers/sketch'
import { isEqual } from 'es-toolkit/predicate'

import { exportFigFile } from '@kalka/core/io'
import type { SceneGraph } from '@kalka/scene-graph'

import { parseFigFileViaWorker } from '#core/io/formats/fig/read'
import {
  createFigPopulationWorker,
  releaseFigPopulationWorker
} from '#core/kiwi/fig/population/client'

setDefaultTimeout(20_000)

const opened: SceneGraph[] = []
afterEach(() => opened.splice(0).forEach(releaseFigPopulationWorker))

/** Two shapes and a text on a page each, read by a worker that holds the file. */
async function openInWorker() {
  const file = await draw((graph) => {
    add(graph, 'RECTANGLE', 'Shape')
    add(graph, 'RECTANGLE', 'Other shape')
    for (const name of ['Second', 'Third'])
      add(graph, 'TEXT', `${name} text`, {}, graph.addPage(name))
  })
  const graph = await parseFigFileViaWorker(bufferOf(file), { populate: 'first-page' })
  opened.push(graph)
  const pageIds = graph.getPages().map(({ id }) => id)
  const rename = () =>
    graph.updateNode(graph.getChildren(pageIds[0])[0].id, { name: 'Renamed shape' })
  return { file, graph, pageIds, rename, worker: createFigPopulationWorker(graph) }
}

const namesIn = (file: Uint8Array) => [...recordsIn(file).values()].map(({ name }) => name)

describe('a document opened by a worker', () => {
  test('is saved as the bytes it was opened from', async () => {
    const { file, graph } = await openInWorker()
    expect(await exportFigFile(graph)).toEqual(file)
  })

  test('is saved as those bytes after another of its pages is loaded', async () => {
    const { file, graph, pageIds, worker } = await openInWorker()
    expect(await worker?.populate(pageIds[1])).toBe(true)
    expect(graph.getChildren(pageIds[1])).toHaveLength(1)
    expect(await exportFigFile(graph)).toEqual(file)
  })

  test('is saved with the edited record changed, and no other', async () => {
    const { file, graph, rename } = await openInWorker()
    const before = recordsIn(file)
    rename()

    const saved = await exportFigFile(graph)

    const after = recordsIn(saved)
    expect([...after.keys()]).toEqual([...before.keys()])
    const changed = [...after].filter(([id, record]) => !isEqual(record, before.get(id)))
    expect(changed.map(([id, { name }]) => [before.get(id)?.name, name])).toEqual([
      ['Shape', 'Renamed shape']
    ])
  })

  test('is still saved by the worker once it no longer loads pages for it', async () => {
    const { graph, pageIds, rename, worker } = await openInWorker()
    rename()
    expect(await worker?.populate(pageIds[1])).toBeNull()
    worker?.terminate()
    expect(namesIn(await exportFigFile(graph))).toContain('Renamed shape')
  })

  test('is saved without the worker when a page load was given up', async () => {
    const { graph, pageIds, rename, worker } = await openInWorker()
    const given = new AbortController()
    const loading = worker?.populate(pageIds[2], given.signal)
    given.abort()
    await expect(loading).rejects.toThrow('Aborted')
    rename()
    expect(namesIn(await exportFigFile(graph))).toContain('Renamed shape')
  })
})
