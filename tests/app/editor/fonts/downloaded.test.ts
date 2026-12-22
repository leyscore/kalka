import { afterEach, beforeEach, expect, test } from 'bun:test'

import {
  downloadedFonts,
  removeDownloadedFonts,
  summarizeDownloadedFonts
} from '@/app/editor/fonts/downloaded'

import { memoryFileSystem } from '#tests/helpers/tauri/memory-fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

/** Where the app has kept fonts since its first version: moving them would download all again. */
const FOLDER = 'cache/v1/font-cache/v1'
const LIST = `${FOLDER}/manifest`

let disk: Awaited<ReturnType<typeof memoryFileSystem>>

beforeEach(async () => {
  disk = await memoryFileSystem()
})
afterEach(clearTauriMocks)

const bytes = (...values: number[]) => new Uint8Array(values).buffer

test('gives back a font for the characters it was downloaded for', async () => {
  await downloadedFonts.write('Noto Sans', 'Bold', bytes(1, 2), 'abca')
  expect(await downloadedFonts.read('Noto Sans', 'Bold', 'cab')).toEqual(bytes(1, 2))
  expect(await downloadedFonts.read('Noto Sans', 'Bold', 'abcd')).toBeNull()
  expect(await downloadedFonts.read('Noto Sans', 'Bold')).toBeNull()
  expect(await downloadedFonts.read('Noto Sans', 'Regular', 'abc')).toBeNull()
})

test('says how much room they take', async () => {
  const none = { count: 0, byteLength: 0, updatedAt: null }
  expect(await summarizeDownloadedFonts()).toEqual(none)
  const before = Date.now()
  await downloadedFonts.write('Geist', 'Regular', bytes(1, 2, 3))
  await downloadedFonts.write('Geist', 'Bold', bytes(1, 2))
  const summary = await summarizeDownloadedFonts()
  expect(summary).toMatchObject({ count: 2, byteLength: 5 })
  expect(summary.updatedAt).toBeGreaterThanOrEqual(before)

  await removeDownloadedFonts()
  expect(await summarizeDownloadedFonts()).toEqual(none)
  expect([...disk.keys()]).toEqual([])
})

test('fonts that arrive together are all kept', async () => {
  const styles = ['Light', 'Regular', 'Medium', 'Bold']
  await Promise.all(styles.map((style) => downloadedFonts.write('Geist', style, bytes(1))))
  expect(await summarizeDownloadedFonts()).toMatchObject({ count: 4 })
})

test('a file that is not whole is as good as none', async () => {
  await downloadedFonts.write('Geist', 'Regular', bytes(1, 2, 3))
  const path = [...disk.keys()].find((name) => name.endsWith('.ttf')) ?? ''
  expect(path).toStartWith(`${FOLDER}/files/`)
  for (const damaged of [
    [1, 2],
    [1, 2, 4]
  ]) {
    disk.set(path, new Uint8Array(damaged))
    expect(await downloadedFonts.read('Geist', 'Regular')).toBeNull()
  }
})

test('reads the list an earlier version wrote', async () => {
  // SHA-256 of "Geist", a null character, "Regular", another one and no characters.
  const key = new Bun.CryptoHasher('sha256').update('Geist\0Regular\0').digest('hex')
  const data = new Uint8Array([7, 8])
  const entry = {
    family: 'Geist',
    style: 'Regular',
    file: `${key}.ttf`,
    byteLength: 2,
    updatedAt: 250,
    sha256: new Bun.CryptoHasher('sha256').update(data).digest('hex')
  }
  const list = { updatedAt: 300, value: { version: 1, entries: { [key]: entry } } }
  disk.set(LIST, new TextEncoder().encode(JSON.stringify(list)))
  disk.set(`${FOLDER}/files/${key}.ttf`, data)
  expect(await downloadedFonts.read('Geist', 'Regular')).toEqual(data.buffer)
  expect(await summarizeDownloadedFonts()).toEqual({ count: 1, byteLength: 2, updatedAt: 250 })
})
