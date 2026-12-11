import { describe, expect, test } from 'bun:test'

import { writeKalkaArchive } from '#core/io/formats/kalka'

import { sampleDocument } from './sample'

describe('a Kalka document written between frames', () => {
  test('is the document written in one stretch, byte for byte', async () => {
    const graph = sampleDocument()
    let pauses = 0
    const paused = await writeKalkaArchive(graph, {
      pause: async () => {
        pauses++
        await Promise.resolve()
      }
    })
    expect(pauses).toBeGreaterThan(1)
    expect(paused).toEqual(await writeKalkaArchive(graph))
  })

  test('is given up when the pause rejects, as when the document changed meanwhile', async () => {
    const graph = sampleDocument()
    const changed = new Error('The document changed')
    let pauses = 0
    const write = writeKalkaArchive(graph, {
      pause: () => (++pauses === 2 ? Promise.reject(changed) : Promise.resolve())
    })
    expect(write).rejects.toBe(changed)
  })
})
