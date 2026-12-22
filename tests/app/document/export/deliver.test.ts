import { afterEach, describe, expect, test } from 'bun:test'

import { deliverFile, type FileToSave } from '@/app/document/export/deliver'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  await clearTauriMocks()
  Reflect.deleteProperty(globalThis, 'window')
})

const picture: FileToSave = {
  name: 'Poster@2x.png',
  type: { label: 'PNG', extension: 'png', mime: 'image/png' },
  content: new Uint8Array([1, 2, 3])
}

/** Delivers the picture; returns whether it was, and what was downloaded. */
async function deliver() {
  const downloads: unknown[][] = []
  const delivered = await deliverFile(picture, (...download) => downloads.push(download))
  return { delivered, downloads }
}

describe('delivering a file', () => {
  test("goes where the desktop's dialog says, or nowhere when it is cancelled", async () => {
    let path: string | null = '/work/Poster.png'
    const written: unknown[] = []
    await mockTauriIPC((command, args, options) => {
      if (command === 'plugin:dialog|save') {
        expect(args).toEqual({
          options: {
            defaultPath: 'Poster@2x.png',
            filters: [{ name: 'PNG', extensions: ['png'] }]
          }
        })
        return path
      }
      written.push([command, [...new Uint8Array(args as ArrayBuffer)], options])
      return null
    })
    expect(await deliver()).toEqual({ delivered: true, downloads: [] })
    expect(written).toEqual([
      [
        'plugin:fs|write_file',
        [1, 2, 3],
        { headers: { path: '%2Fwork%2FPoster.png', options: undefined } }
      ]
    ])
    path = null
    expect(await deliver()).toEqual({ delivered: false, downloads: [] })
    expect(written).toHaveLength(1)
  })

  test.each([
    ['cancelled', 'AbortError', 0],
    ['refused', 'NotAllowedError', 1]
  ])("a browser's picker that is %s", async (_, name, downloaded) => {
    Object.assign(globalThis, {
      window: { showSaveFilePicker: () => Promise.reject(new DOMException('No', name)) }
    })
    const { delivered, downloads } = await deliver()
    expect(delivered).toBe(downloaded === 1)
    expect(downloads).toHaveLength(downloaded)
  })

  test('is downloaded where the browser cannot ask', async () => {
    const { delivered, downloads } = await deliver()
    expect(delivered).toBe(true)
    expect(downloads).toEqual([[new Uint8Array([1, 2, 3]), 'Poster@2x.png', 'image/png']])
  })
})
