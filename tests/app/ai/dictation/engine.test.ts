import { expect, test } from 'bun:test'

import { chooseDictationEngine, transcriptionConnection } from '@/app/ai/dictation/engine'
import { setSpeechKey } from '@/app/ai/dictation/services/keys'
import type { AIModelConnection } from '@/app/ai/models/types'
import type { DictationChoice } from '@/app/settings/preferences/choices'

import { asDouble } from '#tests/helpers/doubles'

const openai: AIModelConnection = {
  id: 'openai-1',
  providerID: 'openai',
  customBaseURL: '',
  customAPIType: 'responses',
  credentialProfileId: 'openai-1'
}
const anthropic: AIModelConnection = { ...openai, id: 'anthropic-1', providerID: 'anthropic' }

function recognizer(
  onDevice: 'available' | 'downloadable' | 'unavailable' | null
): SpeechRecognizerConstructor {
  const available = onDevice === null ? undefined : () => Promise.resolve(onDevice)
  // The engine only asks what the recognizer offers; it never builds one here.
  return asDouble<SpeechRecognizerConstructor>({ available })
}

test('the browser’s on-device model comes first, so the audio stays on the computer', async () => {
  const engine = await chooseDictationEngine('fr-FR', recognizer('available'), openai, true)
  expect(engine?.kind).toBe('on-device')
})

test('without the browser’s on-device model, Kalka’s own model on the computer comes next, before any account', async () => {
  expect(
    (await chooseDictationEngine('fr-FR', recognizer('downloadable'), openai, true))?.kind
  ).toBe('local')
  expect((await chooseDictationEngine('fr-FR', null, null, true))?.kind).toBe('local')
})

test('an OpenAI connection transcribes only when the model on the computer cannot', async () => {
  expect(
    (await chooseDictationEngine('fr-FR', recognizer('downloadable'), openai, false))?.kind
  ).toBe('provider')
  expect((await chooseDictationEngine('fr-FR', null, openai, false))?.kind).toBe('provider')
})

test('the browser’s own service is the last resort, and nothing at all means no dictation', async () => {
  expect((await chooseDictationEngine('en-US', recognizer(null), null, false))?.kind).toBe(
    'browser'
  )
  expect(await chooseDictationEngine('en-US', null, null, false)).toBeNull()
})

test('only an OpenAI connection can transcribe', () => {
  expect(transcriptionConnection([anthropic, openai])?.id).toBe('openai-1')
  expect(transcriptionConnection([anthropic])).toBeNull()
})

const nothingHere = () =>
  Promise.resolve({
    system: { available: false, installed: false },
    installed: null,
    catalog: [],
    downloaded: [],
    download: null
  })

test('a model already on the computer comes before Kalka’s download: macOS’s own, then another app’s', async () => {
  const macOS = () =>
    Promise.resolve({
      system: { available: true, installed: false },
      installed: null,
      catalog: [],
      downloaded: [],
      download: null
    })
  expect(await chooseDictationEngine('fr-FR', null, openai, true, macOS)).toEqual({
    kind: 'system',
    installed: false
  })
  const macWhisper = () =>
    Promise.resolve({
      system: { available: false, installed: false },
      installed: { app: 'MacWhisper', model: 'large-v3-turbo' },
      catalog: [],
      downloaded: [],
      download: null
    })
  expect(await chooseDictationEngine('fr-FR', null, openai, true, macWhisper)).toEqual({
    kind: 'installed',
    app: 'MacWhisper',
    model: 'large-v3-turbo'
  })
  expect((await chooseDictationEngine('fr-FR', null, openai, true, nothingHere))?.kind).toBe(
    'local'
  )
})

test('where the desktop app runs the first model itself, that one is downloaded, before any account', async () => {
  const mac = async () => ({ ...(await nothingHere()), firstModel: 'whisper-base' as const })
  expect(await chooseDictationEngine('fr-FR', null, openai, true, mac)).toEqual({
    kind: 'local',
    model: 'whisper-base'
  })
})

test('the browser’s on-device model still comes before the computer’s', async () => {
  const macOS = () =>
    Promise.resolve({
      system: { available: true, installed: true },
      installed: null,
      catalog: [],
      downloaded: [],
      download: null
    })
  expect(
    (await chooseDictationEngine('fr-FR', recognizer('available'), null, true, macOS))?.kind
  ).toBe('on-device')
})

test('“This computer only” never sends the voice away, whatever is connected', async () => {
  const choose = (local: boolean) =>
    chooseDictationEngine('fr-FR', recognizer(null), openai, local, nothingHere, 'computer')
  expect((await choose(true))?.kind).toBe('local')
  expect(await choose(false)).toBeNull()
})

test('a service comes first once the person picks it, and is passed over without its account', async () => {
  const choose = (connection: AIModelConnection | null, choice: DictationChoice) =>
    chooseDictationEngine('fr-FR', recognizer('available'), connection, true, nothingHere, choice)
  expect((await choose(openai, 'openai'))?.kind).toBe('provider')
  expect((await choose(null, 'openai'))?.kind).toBe('on-device')
  expect((await choose(openai, 'groq'))?.kind).toBe('on-device')
  await setSpeechKey('groq', 'gsk-test')
  expect(await choose(openai, 'groq')).toEqual({ kind: 'service', service: 'groq' })
  await setSpeechKey('groq', '')
})
