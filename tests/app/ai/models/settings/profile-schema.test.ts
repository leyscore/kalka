import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import {
  modelProfileSchema,
  type ModelProfileValidationContext
} from '@/app/ai/models/settings/profile-editor/schema'

const FILLED = {
  name: 'Artist',
  modelID: 'listed-model',
  customModelID: '',
  baseURL: '',
  credential: false,
  tools: true
}

/** What the form says is wrong, field by field, about a model of Design being saved. */
function problems(
  changes: Partial<typeof FILLED>,
  about: Partial<ModelProfileValidationContext> = {}
) {
  const schema = modelProfileSchema(
    {
      customModel: false,
      providerKind: 'api',
      provider: {},
      design: true,
      intent: 'save',
      ...about
    },
    { requiredField: 'missing', invalidURL: 'not a URL', designToolsRequired: 'cannot draw' }
  )
  const { issues = [] } = v.safeParse(schema, { ...FILLED, ...changes })
  return Object.fromEntries(issues.map((issue) => [v.getDotPath(issue), issue.message]))
}

const OWN = { customModel: true }

describe('the model is checked', () => {
  test('in the field where it is given, listed or typed', () => {
    expect(problems({})).toEqual({})
    expect(problems({ modelID: '' })).toEqual({ modelID: 'missing' })
    expect(problems({}, OWN)).toEqual({ customModelID: 'missing' })
    expect(problems({ modelID: '', customModelID: 'own' }, OWN)).toEqual({})
  })

  test('for tools if it is to design, along with everything else', () => {
    expect(problems({ tools: false, name: '' })).toEqual({
      name: 'missing',
      modelID: 'cannot draw'
    })
    expect(problems({ tools: false, customModelID: 'own' }, OWN)).toEqual({
      customModelID: 'cannot draw'
    })
    expect(problems({ tools: false }, { design: false })).toEqual({})
  })

  test('unless Pi chooses it', () => {
    for (const intent of ['save', 'test'] as const)
      expect(problems({ modelID: '' }, { providerKind: 'harness', intent })).toEqual({})
  })
})

test('a key is needed to test a model whose provider asks for one', () => {
  expect(problems({}, { intent: 'test' })).toEqual({ credential: 'missing' })
  expect(problems({}, { intent: 'test', provider: { optionalAPIKey: true } })).toEqual({})
})
