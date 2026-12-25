import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { emptyProjectMemory } from '@kalka/scene-graph'

import { refreshAIProviderStatus } from '@/app/ai/chat/storage'
import { aiModelSettings, setModelConnectionAPIKey } from '@/app/ai/models'
import { canPlanFrom, suggestPages } from '@/app/project/plan/suggest'

import { connectionTo, modelSettings, savedModel } from '#tests/helpers/ai/model-settings'
import { fetchStub } from '#tests/helpers/fetch'

const CONNECTION = connectionTo('openrouter')
const settings = aiModelSettings.value
const brief = { ...emptyProjectMemory().brief, about: 'A site to book bike repairs' }
const source = { name: 'Wheelhouse', kind: 'website' as const, brief }
let asked = ''
let answer = ''
let fetching = spyOn(globalThis, 'fetch')

beforeEach(async () => {
  fetching = spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async (input, init) => {
      asked = await new Request(input, init).text()
      const message = { role: 'assistant', content: answer }
      return Response.json({
        id: 'test',
        model: 'test',
        created: 0,
        object: 'chat.completion',
        choices: [{ index: 0, message, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
      })
    })
  )
  const model = savedModel('writer', 'openrouter')
  aiModelSettings.value = modelSettings([CONNECTION], [model])
  await setModelConnectionAPIKey(CONNECTION.id, 'my-key')
  await refreshAIProviderStatus()
})
afterEach(async () => {
  fetching.mockRestore()
  await setModelConnectionAPIKey(CONNECTION.id, '')
  aiModelSettings.value = settings
})

describe('pages suggested from the brief', () => {
  test('are read from the answer, a fence around them or not', async () => {
    answer = '```json\n[{"name":"Home","sections":["Hero"]},{"name":"Book"}]\n```'
    expect(await suggestPages(source, new AbortController().signal)).toEqual([
      { name: 'Home', sections: ['Hero'] },
      { name: 'Book', sections: [] }
    ])
    expect(asked).toContain('A site to book bike repairs')
    expect(asked).toContain('Wheelhouse')
  })

  test('an answer that is no list is an error', async () => {
    answer = 'I would start with a home page.'
    await expect(suggestPages(source, new AbortController().signal)).rejects.toThrow()
  })

  test('are offered once the brief says something', () => {
    expect(canPlanFrom(source)).toBe(true)
    expect(canPlanFrom({ ...source, brief: emptyProjectMemory().brief })).toBe(false)
  })
})
