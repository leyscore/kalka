import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import type { DocumentContents } from '@/app/document/io/contents'
import { fileAtPath, fileOfHandle } from '@/app/document/io/place'
import { createPlaceWriter } from '@/app/document/io/write'

import { asDouble } from '#tests/helpers/doubles'
import { memoryFileSystem } from '#tests/helpers/tauri/memory-fs'
import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

let files: Map<string, Uint8Array>
beforeEach(async () => {
  files = await memoryFileSystem()
})
afterEach(clearTauriMocks)

/** A writer whose document is one byte, and which counts its own writes for the watch. */
function writerOf(byteAt: () => number | Promise<number>) {
  const noted: number[] = []
  const contents = asDouble<DocumentContents>({
    file: async () => new Uint8Array([await byteAt()])
  })
  const writeTo = createPlaceWriter({
    contents,
    documentName: () => 'Poster',
    onOwnWrite: () => noted.push(files.size)
  })
  return { writeTo, noted }
}

const poster = fileAtPath('/work/poster.fig')

describe('writing a document to its place', () => {
  test('puts its bytes in the file, and tells the watch before and after', async () => {
    const { writeTo, noted } = writerOf(() => 7)
    expect(await writeTo(poster)).toBe(true)
    expect(files.get('/work/poster.fig')).toEqual(new Uint8Array([7]))
    // No file yet as the write starts, one as it ends: a long write is ours to its end.
    expect(noted).toEqual([0, 1])
  })

  test('ends one save before it builds the next, so the newer state is what stays', async () => {
    const built = Promise.withResolvers<number>()
    const states = [() => built.promise, () => 7]
    const { writeTo } = writerOf(() => states.shift()?.() ?? 0)
    const autosave = writeTo(poster)
    const manual = writeTo(poster)
    await Bun.sleep(1)
    expect(states).toHaveLength(1)
    built.resolve(5)
    expect(await Promise.all([autosave, manual])).toEqual([true, true])
    expect(files.get('/work/poster.fig')).toEqual(new Uint8Array([7]))
  })

  test('keeps the newer state when the disk takes long over the older one', async () => {
    let content = 0
    await mockTauriIPC(async (command, args) => {
      if (command !== 'plugin:fs|write_file') return null
      const [state] = new Uint8Array(args as ArrayBuffer)
      await Bun.sleep(state === 5 ? 20 : 1)
      content = state
      return null
    })
    const states = [5, 7]
    const { writeTo } = writerOf(() => states.shift() ?? 0)
    await Promise.all([writeTo(poster), writeTo(poster)])
    expect(content).toBe(7)
  })

  test('writes a new place whatever another one holds', async () => {
    const { writeTo } = writerOf(() => 8)
    await writeTo(poster)
    await writeTo(fileAtPath('/work/copy.fig'))
    expect([...files.keys()]).toEqual(['/work/poster.fig', '/work/copy.fig'])
  })

  test('fails as the disk does, and writes the same state when asked again', async () => {
    await mockTauriIPC(() => Promise.reject(new Error('The disk is full')))
    const { writeTo } = writerOf(() => 1)
    await expect(writeTo(poster)).rejects.toThrow('The disk is full')
    files = await memoryFileSystem()
    expect(await writeTo(poster)).toBe(true)
    expect(files.has('/work/poster.fig')).toBe(true)
  })

  test('writes a save that waited for one that failed', async () => {
    let full = true
    await mockTauriIPC((command) => {
      if (command === 'plugin:fs|write_file' && full) {
        full = false
        throw new Error('The disk is full')
      }
      return null
    })
    const { writeTo } = writerOf(() => 1)
    const failing = writeTo(poster)
    const waiting = writeTo(poster)
    await expect(failing).rejects.toThrow('The disk is full')
    expect(await waiting).toBe(true)
  })

  test("writes a browser's handle, and closes it", async () => {
    const steps: string[] = []
    const handle = asDouble<FileSystemFileHandle>({
      kind: 'file',
      name: 'poster.fig',
      createWritable: async () => ({
        write: async (bytes: Uint8Array) => void steps.push(`write ${bytes.join(' ')}`),
        close: async () => void steps.push('close')
      })
    })
    expect(await writerOf(() => 3).writeTo(fileOfHandle(handle))).toBe(true)
    expect(steps).toEqual(['write 3', 'close'])
  })

  test('writes nothing in a browser for a file known by its address only', async () => {
    await clearTauriMocks()
    const { writeTo } = writerOf(() => 1)
    expect(await writeTo(fileAtPath('https://example.com/poster.fig'))).toBe(false)
  })
})
