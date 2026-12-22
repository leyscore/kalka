import { describe, expect, test } from 'bun:test'

import { onlyLookedBefore } from '@/app/settings/preferences/earlier-access'

/** The models as 0.2 stored them: Pi as `design`, or another provider's model. */
function modelsOf02(permissionMode: string, design = 'model-pi') {
  return {
    version: 1,
    connections: [
      { id: 'connection-key', providerID: 'openrouter' },
      { id: 'connection-pi', providerID: 'harness:pi' }
    ],
    models: [
      { id: 'model-key', connectionId: 'connection-key' },
      { id: 'model-pi', connectionId: 'connection-pi', harnessPermissionMode: permissionMode }
    ],
    assignments: { design }
  }
}

describe('Pi set to look only by an earlier version', () => {
  test('is carried over, with or without preferences stored beside it', () => {
    const models = modelsOf02('allow-reads')
    expect(onlyLookedBefore(null, models)).toBe(true)
    const preferences = { version: 1, chat: { reasoningDisplay: 'expanded' } }
    expect(onlyLookedBefore(preferences, models)).toBe(true)
  })

  test.each(['ask', 'read', 'full'])('gives way to the access chosen since, %s', (access) => {
    expect(onlyLookedBefore({ chat: { access } }, modelsOf02('allow-reads'))).toBe(false)
  })

  test.each([
    ['a wider choice', modelsOf02('allow-edits')],
    ['the widest choice', modelsOf02('allow-all')],
    ['a model that does not design', modelsOf02('allow-reads', 'model-key')],
    ['nothing', null],
    ['something else', { models: 'pi' }]
  ])('is not made up from %s', (_, models) => {
    expect(onlyLookedBefore(null, models)).toBe(false)
  })
})
