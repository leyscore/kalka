import { expect, test } from 'bun:test'

import { chooseDictationEngine, transcriptionConnection } from '@/app/ai/dictation/engine'
import type { AIModelConnection } from '@/app/ai/models/types'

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
