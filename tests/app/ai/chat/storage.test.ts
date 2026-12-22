import { afterEach, beforeEach, expect, spyOn, test, type Mock } from 'bun:test'

import type { AIProviderID } from '@kalka/core/constants'

import { apiKeyStatus, isConfigured } from '@/app/ai/chat/storage'
import {
  modelSettingsSnapshot,
  replaceAIModelSettings,
  resolveModelConnectionAPIKey
} from '@/app/ai/models'
import { appCredentialServices } from '@/app/settings/credentials/app'
import { CredentialStoreError } from '@/app/settings/credentials/types'

import { connectionTo, modelSettings, savedModel } from '#tests/helpers/ai/model-settings'

const before = modelSettingsSnapshot()
let read: Mock<typeof appCredentialServices.resolver.resolve>
beforeEach(() => {
  read = spyOn(appCredentialServices.resolver, 'resolve')
  // A computer without a place to keep secrets, such as Linux without a keyring.
  read.mockRejectedValue(new CredentialStoreError('unavailable', 'No keyring'))
})
afterEach(() => {
  read.mockRestore()
  apiKeyStatus.value = 'missing'
  replaceAIModelSettings(before)
})

/** Makes a provider the one that designs, and gives its connection's ID. */
function designWith(providerID: AIProviderID): string {
  const connection = connectionTo(providerID, { customBaseURL: 'http://localhost:11434/v1' })
  replaceAIModelSettings(modelSettings([connection], [savedModel('design', providerID)]))
  return connection.id
}

test('a server of one’s own is used without a key where none can be kept', async () => {
  const id = designWith('openai-compatible')
  for (const status of ['missing', 'unavailable', 'configured'] as const) {
    apiKeyStatus.value = status
    expect(isConfigured.value).toBe(true)
  }
  expect(await resolveModelConnectionAPIKey(id)).toBeNull()

  // A locked store may hold its key, so it is opened rather than passed over.
  apiKeyStatus.value = 'locked'
  expect(isConfigured.value).toBe(false)
  read.mockRejectedValue(new CredentialStoreError('locked', 'Locked'))
  await expect(resolveModelConnectionAPIKey(id)).rejects.toThrow('Locked')
})

test('a provider that needs a key is not used without one', async () => {
  const id = designWith('openrouter')
  apiKeyStatus.value = 'unavailable'
  expect(isConfigured.value).toBe(false)
  await expect(resolveModelConnectionAPIKey(id)).rejects.toThrow('No keyring')
})
