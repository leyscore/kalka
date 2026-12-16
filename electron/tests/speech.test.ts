import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  bestInstalledModel,
  modelFolders,
  modelRank,
  speaksLanguage,
  type ModelFolder
} from '../src/handlers/speech/installed'
import { pcmWav } from '../src/handlers/speech/wav'

let home = ''

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'kalka-speech-test-'))
})

afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

async function model(path: string, megabytes: number): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, '')
  await truncate(path, megabytes * 1024 * 1024)
}

test('finds the Whisper models dictation apps keep, in their own folders', () => {
  const mac = modelFolders('darwin', '/Users/ana')
  expect(mac).toContainEqual({
    app: 'MacWhisper',
    path: '/Users/ana/Library/Application Support/MacWhisper/Models'
  })
  expect(mac.map((folder) => folder.app)).toEqual([
    'MacWhisper',
    'VoiceInk',
    'Handy',
    'Buzz',
    'OpenWhispr'
  ])
  // Never another app's sandbox, which macOS would ask the person about.
  expect(mac.some((folder) => folder.path.includes('Containers'))).toBe(false)
  expect(modelFolders('linux', '/home/ana', {}).map((folder) => folder.app)).toEqual([
    'Handy',
    'Buzz',
    'OpenWhispr'
  ])
})

test('ranks a model by its name: the larger and newer, the better', () => {
  expect(modelRank('large-v3-turbo-q5_0')).toBeGreaterThan(modelRank('large-v3'))
  expect(modelRank('large-v3')).toBeGreaterThan(modelRank('medium'))
  expect(modelRank('small.en')).toBeGreaterThan(modelRank('base'))
  expect(modelRank('silero-v5.1.2')).toBe(-1)
})

test('an English-only model is used only for English', () => {
  expect(speaksLanguage('small.en', 'fr-FR')).toBe(false)
  expect(speaksLanguage('small.en-q5_1', 'en-US')).toBe(true)
  expect(speaksLanguage('small', 'fr-FR')).toBe(true)
})

test('picks the best model any app left that speaks the language, skipping test files', async () => {
  const folders: ModelFolder[] = [
    { app: 'MacWhisper', path: join(home, 'MacWhisper') },
    { app: 'Buzz', path: join(home, 'Buzz') },
    { app: 'Handy', path: join(home, 'missing') }
  ]
  await model(join(home, 'MacWhisper', 'ggml-small.bin'), 40)
  await model(join(home, 'MacWhisper', 'ggml-large-v3-turbo.en.bin'), 60)
  await model(join(home, 'Buzz', 'models', 'whisper_cpp', 'ggml-medium.bin'), 50)
  await model(join(home, 'Buzz', 'ggml-large-v3.bin'), 1)

  expect(await bestInstalledModel('fr-FR', folders)).toMatchObject({
    app: 'Buzz',
    name: 'medium'
  })
  expect(await bestInstalledModel('en-US', folders)).toMatchObject({
    app: 'MacWhisper',
    name: 'large-v3-turbo.en'
  })
  expect(await bestInstalledModel('fr-FR', [{ app: 'None', path: join(home, 'missing') }])).toBe(
    null
  )
})

test('writes dictation as a 16 kHz, 16-bit mono WAV file', () => {
  const file = pcmWav(new Float32Array([0, 1, -1, 2]))
  const view = new DataView(file.buffer)
  expect(new TextDecoder().decode(file.slice(0, 4))).toBe('RIFF')
  expect(view.getUint16(20, true)).toBe(1)
  expect(view.getUint32(24, true)).toBe(16_000)
  expect(view.getUint32(40, true)).toBe(8)
  expect([1, 2, 3].map((index) => view.getInt16(44 + index * 2, true))).toEqual([
    0x7fff, -0x7fff, 0x7fff
  ])
})
