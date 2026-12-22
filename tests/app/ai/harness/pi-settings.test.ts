import { expect, test } from 'bun:test'

import { parsePiSettings } from '@/app/ai/harness/pi-settings'

test.each([
  [
    '{"defaultProvider":"openai-codex","defaultModel":" openai-codex/gpt-5.6 "}',
    'openai-codex/gpt-5.6'
  ],
  ['{}', null],
  ['{"defaultModel":"  "}', null],
  ['{"defaultModel":42}', null],
  ['not json', null]
])('in %s, the default model is %p', (settings, model) => {
  expect(parsePiSettings(settings)).toBe(model)
})
