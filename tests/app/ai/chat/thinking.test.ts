import { afterEach, beforeEach, expect, test } from 'bun:test'

import { chatThinkingLevel } from '@/app/ai/chat/thinking'
import {
  modelSettingsSnapshot,
  parseAIModelSettings,
  replaceAIModelSettings,
  setModelRoleAssignment
} from '@/app/ai/models'

import { connectionTo, modelSettings, savedModel } from '#tests/helpers/ai/model-settings'

let before: ReturnType<typeof modelSettingsSnapshot>
beforeEach(() => {
  before = modelSettingsSnapshot()
  replaceAIModelSettings(
    modelSettings(
      [connectionTo('anthropic')],
      [savedModel('artist', 'anthropic'), savedModel('quick', 'anthropic')]
    )
  )
})
afterEach(() => replaceAIModelSettings(before))

test('how hard a model thinks is kept with it, from one start of the app to the next', () => {
  chatThinkingLevel.value = 'high'

  const written = parseAIModelSettings(modelSettingsSnapshot())
  if (!written) throw new Error('The settings do not read back')
  chatThinkingLevel.value = 'off'
  replaceAIModelSettings(written)
  expect(chatThinkingLevel.value).toBe('high')
})

test('each model keeps its own level', () => {
  chatThinkingLevel.value = 'high'
  setModelRoleAssignment('design', 'model-quick')
  expect(chatThinkingLevel.value).toBe('default')
  setModelRoleAssignment('design', 'model-artist')
  expect(chatThinkingLevel.value).toBe('high')
})
