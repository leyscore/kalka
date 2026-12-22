import { afterEach, beforeEach, expect, test } from 'bun:test'

import {
  modelSettingsSnapshot,
  replaceAIModelSettings,
  type AIModelSettings
} from '@/app/ai/models'
import { existingOnboardingConnection } from '@/app/ai/models/settings/onboarding/connections'

import { connectionTo, modelSettings, savedModel } from '#tests/helpers/ai/model-settings'

const PROXY = 'https://proxy.example/v1'

let before: AIModelSettings
beforeEach(() => {
  before = modelSettingsSnapshot()
  const proxy = connectionTo('openai-compatible', { customBaseURL: PROXY })
  const model = savedModel('team/design', 'openai-compatible')
  replaceAIModelSettings(modelSettings([proxy, connectionTo('openai')], [model]))
})
afterEach(() => replaceAIModelSettings(before))

test.each([
  ['a server, before an address is typed', 'openai-compatible', undefined, true],
  ['a server at its address', 'openai-compatible', ` ${PROXY} `, true],
  ['another server', 'openai-compatible', 'http://localhost:11434/v1', false],
  ['a vendor with an account', 'openai', undefined, true],
  ['a vendor without one', 'anthropic', undefined, false]
] as const)('setup finds the connection of %s', (_case, providerID, address, found) => {
  const expected = found ? `connection-${providerID}` : undefined
  expect(existingOnboardingConnection(providerID, address)?.id).toBe(expected)
})

test('a vendor reached through a proxy is not taken for the vendor', () => {
  const proxied = connectionTo('openai', { customBaseURL: PROXY })
  replaceAIModelSettings(modelSettings([proxied], [savedModel('gpt', 'openai')]))
  expect(existingOnboardingConnection('openai')).toBeNull()
})
