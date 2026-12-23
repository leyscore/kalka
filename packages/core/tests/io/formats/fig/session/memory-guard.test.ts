import { afterEach, describe, expect, test } from 'bun:test'

import { bufferOf, draw } from '#core-tests/helpers/fig/file'
import { add } from '#core-tests/helpers/sketch'

import { DocumentTooLargeError, exportFigFile, readFigFile } from '#core/io/formats/fig'
import { writeKalkaArchive } from '#core/io/formats/kalka'
import { memoryGuard } from '#core/kiwi/fig/session/memory-guard'

const memory = (usedJSHeapSize: number) => ({ usedJSHeapSize, jsHeapSizeLimit: 1000 })

/** Calls a guard as a reading of `steps` layers does. */
function read(guard: () => void, steps: number) {
  for (let step = 0; step < steps; step++) guard()
}

describe('the guard of a long reading', () => {
  test('lets it go on while there is room, asking what is used now and then', () => {
    let asked = 0
    const guard = memoryGuard(() => {
      asked++
      return memory(500)
    })
    read(guard, 10_000)
    expect(asked).toBeGreaterThan(1)
    expect(asked).toBeLessThan(100)
  })

  test('stops it before the memory runs out', () => {
    let used = 500
    const guard = memoryGuard(() => memory(used))
    read(guard, 1000)
    used = 900
    expect(() => read(guard, 1000)).toThrow(DocumentTooLargeError)
  })

  test('says nothing where the memory used is not told', () => {
    expect(() =>
      read(
        memoryGuard(() => undefined),
        1000
      )
    ).not.toThrow()
  })
})

describe('a document too large to be written whole', () => {
  afterEach(() => {
    Reflect.deleteProperty(performance, 'memory')
  })

  test('is refused, and stays as it was', async () => {
    const drawn = await draw((graph) => {
      add(graph, 'TEXT', 'Title')
      add(graph, 'TEXT', 'Body', {}, graph.addPage('Second'))
    })
    const graph = await readFigFile(new File([bufferOf(drawn)], 'Kit.fig'), {
      populate: 'first-page'
    })
    const layers = [...graph.getAllNodes()].length
    Object.defineProperty(performance, 'memory', { value: memory(900), configurable: true })
    await expect(writeKalkaArchive(graph)).rejects.toThrow(DocumentTooLargeError)
    expect([...graph.getAllNodes()]).toHaveLength(layers)

    Reflect.deleteProperty(performance, 'memory')
    expect((await writeKalkaArchive(graph)).byteLength).toBeGreaterThan(0)
    expect((await exportFigFile(graph)).byteLength).toBeGreaterThan(0)
  })
})
