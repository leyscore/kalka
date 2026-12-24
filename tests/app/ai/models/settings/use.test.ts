import { afterEach, beforeEach, expect, test } from 'bun:test'

import { effectScope } from 'vue'

import { modelSettingsSnapshot, replaceAIModelSettings } from '@/app/ai/models'
import { useModelSettings } from '@/app/ai/models/settings/use'

import { connectionTo, modelSettings, savedModel } from '#tests/helpers/ai/model-settings'

let before: ReturnType<typeof modelSettingsSnapshot>
beforeEach(() => {
  before = modelSettingsSnapshot()
})
afterEach(() => replaceAIModelSettings(before))

/** What Settings says of a model that has no key saved. */
async function withoutKey(...connection: Parameters<typeof connectionTo>) {
  const server = connectionTo(...connection)
  replaceAIModelSettings(modelSettings([server], [savedModel('mine', server.providerID)]))
  const scope = effectScope()
  const settings = scope.run(useModelSettings)
  if (!settings) throw new Error('The scope has ended')
  await settings.refreshStatuses()
  const { connections, designReady } = settings
  const said = { readiness: connections.value[0].readiness, designs: designReady.value }
  scope.stop()
  return said
}

test('a server of your own is connected without a key, once it has an address', async () => {
  const address = { customBaseURL: 'http://127.0.0.1:11434/v1' }
  expect(await withoutKey('openai-compatible', address)).toEqual({
    readiness: 'connected',
    designs: true
  })
  expect(await withoutKey('openai-compatible')).toEqual({
    readiness: 'needs-address',
    designs: false
  })
})

test('a service that asks for a key is not', async () => {
  expect(await withoutKey('anthropic')).toEqual({ readiness: 'needs-key', designs: false })
})
