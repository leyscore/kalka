import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CATALOG, catalogFor, parakeetSpeaks } from '../src/handlers/speech/catalog'
import { cancelDownload, startDownload, type DownloadState } from '../src/handlers/speech/download'
import { modelRank, speaksLanguage } from '../src/handlers/speech/installed'
import { parakeetText } from '../src/handlers/speech/output'

let folder = ''

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'kalka-speech-download-'))
})

afterEach(async () => {
  cancelDownload()
  await rm(folder, { recursive: true, force: true })
})

async function settled(state: DownloadState): Promise<DownloadState> {
  for (let tries = 0; state.status === 'downloading' && tries < 200; tries++) {
    await Bun.sleep(5)
  }
  return state
}

test('offers Parakeet first to European languages, Whisper to the others', () => {
  expect(catalogFor('fr-FR')).toEqual(['parakeet', 'whisper-turbo', 'whisper-small'])
  expect(catalogFor('en')).toEqual(['parakeet', 'whisper-turbo', 'whisper-small'])
  expect(catalogFor('ja-JP')).toEqual(['whisper-turbo', 'whisper-small', 'whisper-base'])
  expect(parakeetSpeaks('uk')).toBe(true)
  expect(parakeetSpeaks('zh-CN')).toBe(false)
})

test('a Parakeet model found on the computer speaks only its European languages', () => {
  expect(speaksLanguage('parakeet-tdt-0.6b-v3-q4_0', 'de-DE')).toBe(true)
  expect(speaksLanguage('parakeet-tdt-0.6b-v3-q4_0', 'ko-KR')).toBe(false)
  expect(modelRank('parakeet-tdt-0.6b-v3')).toBeGreaterThan(modelRank('small'))
})

test("keeps Parakeet's words and drops its timestamps", () => {
  expect(
    parakeetText('[00:00.000 --> 00:02.000]  Bonjour à tous\n[00:02.000 --> 00:03.000] ça va\n')
  ).toBe('Bonjour à tous ça va')
})

test('downloads a model through a part file, then names it', async () => {
  const bytes = new Uint8Array([1, 2, 3, 4, 5])
  const state = startDownload('whisper-base', folder, async (url) => {
    expect(url).toBe(CATALOG['whisper-base'].url)
    return new Response(bytes, { headers: { 'content-length': '5' } })
  })
  expect(state.status).toBe('downloading')
  await settled(state)
  expect(state).toMatchObject({ status: 'done', received: 5, total: 5 })
  expect(await readdir(folder)).toEqual([CATALOG['whisper-base'].file])
  expect(new Uint8Array(await readFile(join(folder, CATALOG['whisper-base'].file)))).toEqual(bytes)
})

test('a failed download leaves nothing behind', async () => {
  const state = startDownload(
    'whisper-small',
    folder,
    async () => new Response('', { status: 404 })
  )
  await settled(state)
  expect(state.status).toBe('failed')
  expect(await readdir(folder)).toEqual([])
})
