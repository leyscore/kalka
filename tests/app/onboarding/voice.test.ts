import { expect, test } from 'bun:test'

import type { ComputerSpeech } from '@/app/ai/dictation/system'
import { welcomeVoice } from '@/app/onboarding/voice'

const nothing: ComputerSpeech = {
  system: { available: false, installed: false },
  installed: null,
  catalog: [],
  downloaded: [],
  download: null
}

test('in the browser the chat dictates with its own model, so nothing is offered', () => {
  expect(welcomeVoice({ ...nothing, catalog: ['parakeet'] }, false)).toEqual({ kind: 'web' })
})

test("prefers macOS's own model, then another app's, then a choice to download", () => {
  expect(welcomeVoice(null, true)).toEqual({ kind: 'looking' })
  expect(
    welcomeVoice(
      {
        ...nothing,
        system: { available: true, installed: false },
        installed: { app: 'MacWhisper', model: 'small' },
        catalog: ['parakeet']
      },
      true
    )
  ).toEqual({ kind: 'system', installed: false })
  expect(
    welcomeVoice(
      { ...nothing, installed: { app: 'MacWhisper', model: 'small' }, catalog: ['parakeet'] },
      true
    )
  ).toEqual({ kind: 'installed', app: 'MacWhisper', model: 'small' })
  expect(
    welcomeVoice({ ...nothing, catalog: ['parakeet', 'whisper-turbo', 'whisper-small'] }, true)
  ).toEqual({ kind: 'choose', models: ['parakeet', 'whisper-turbo', 'whisper-small'] })
  expect(welcomeVoice(nothing, true)).toEqual({ kind: 'web' })
})
