import { describe, expect, test } from 'bun:test'

import { agentModelName, chosenOption, sessionOffer } from '@/app/ai/acp/offer'
import { createAgentSettings } from '@/app/ai/acp/settings'
import { createDeferred } from '@/app/runtime/deferred'

import { claudeOptions } from '#tests/helpers/agents/session-options'

describe('sessionOffer', () => {
  test('reads the models and efforts of Claude Code', () => {
    const { effort, model } = sessionOffer({ configOptions: claudeOptions() })
    expect(model?.current).toBe('default')
    expect(model?.options).toEqual([
      { value: 'default', name: 'Default (recommended)', about: 'Opus 5.6' },
      { value: 'opus', name: 'Opus 5.6', about: 'For complex work and everyday tasks' },
      { value: 'sonnet[1m]', name: 'Sonnet 5.6', about: 'For long sessions', context: '1M' }
    ])
    expect(effort?.options.map(({ value }) => value)).toEqual(['default', 'low', 'max'])
  })

  test('takes the list of models of an agent without settings, such as Gemini CLI', () => {
    const offer = sessionOffer({
      models: {
        currentModelId: 'auto',
        availableModels: [
          { modelId: 'auto', name: 'Auto' },
          { modelId: 'gemini-pro', name: 'Gemini Pro', description: 'Gemini Pro' }
        ]
      }
    })
    expect(offer).toEqual({
      model: {
        configId: null,
        current: 'auto',
        options: [
          { value: 'auto', name: 'Auto' },
          { value: 'gemini-pro', name: 'Gemini Pro' }
        ]
      }
    })
  })

  test('is empty for an agent that decides by itself', () => {
    expect(sessionOffer({})).toEqual({})
    expect(sessionOffer({ configOptions: [], models: null })).toEqual({})
  })
})

test('a choice the agent no longer has gives way to where the agent stands', () => {
  const { model } = sessionOffer({ configOptions: claudeOptions('opus') })
  expect(chosenOption(model, 'sonnet[1m]')?.name).toBe('Sonnet 5.6')
  expect(chosenOption(model, 'retired')?.name).toBe('Opus 5.6')
  expect(chosenOption(undefined, 'opus')).toBeUndefined()
})

test('the default goes by the model behind it', () => {
  expect(agentModelName(sessionOffer({ configOptions: claudeOptions() }))).toBe('Opus 5.6')
  expect(agentModelName({})).toBeUndefined()
})

describe('createAgentSettings', () => {
  /** An agent like Claude Code: another model starts on its default effort. */
  function agent(choice: { model?: string; effort?: string }, refuses: string[] = []) {
    let options = claudeOptions()
    const asked: string[] = []
    const refused: string[] = []
    const settings = createAgentSettings({
      sessionId: 'session',
      offer: sessionOffer({ configOptions: options }),
      wanted: () => choice,
      onRefused: (setting) => refused.push(setting),
      connection: {
        unstable_setSessionModel: async ({ modelId }) => {
          asked.push(`listed=${modelId}`)
          return {}
        },
        setSessionConfigOption: async ({ configId, value }) => {
          asked.push(`${configId}=${value}`)
          if (refuses.includes(value)) throw new Error('Not on this plan')
          const [model, effort] = options.map(({ currentValue }) => currentValue)
          options =
            configId === 'model' ? claudeOptions(value, 'default') : claudeOptions(model, value)
          expect(effort).toBeDefined()
          return { configOptions: options }
        }
      }
    })
    return { asked, refused, settings, choice }
  }

  test('asks for the model, then the effort, once', async () => {
    const { asked, settings } = agent({ model: 'opus', effort: 'max' })
    await settings.apply()
    await settings.apply()
    expect(asked).toEqual(['model=opus', 'effort=max'])
  })

  test('gives the effort again to another model', async () => {
    const { asked, choice, settings } = agent({ model: 'opus', effort: 'max' })
    await settings.apply()
    choice.model = 'sonnet[1m]'
    await settings.apply()
    expect(asked.slice(2)).toEqual(['model=sonnet[1m]', 'effort=max'])
  })

  test('asks for nothing when nothing was chosen, or the choice is gone', async () => {
    const nothing = agent({})
    await nothing.settings.apply()
    expect(nothing.asked).toEqual([])
    const gone = agent({ model: 'retired' })
    await gone.settings.apply()
    expect(gone.asked).toEqual([])
  })

  test('says when the agent refuses, and goes on with the next setting', async () => {
    const { asked, refused, settings } = agent({ model: 'opus', effort: 'low' }, ['opus'])
    await settings.apply()
    await settings.apply()
    expect(refused).toEqual(['model'])
    expect(asked).toEqual(['model=opus', 'effort=low'])
  })

  test('leaves alone what the agent changed by itself, until another choice', async () => {
    const { asked, choice, settings } = agent({ model: 'opus' })
    await settings.apply()
    settings.update(sessionOffer({ configOptions: claudeOptions('sonnet[1m]') }))
    await settings.apply()
    expect(asked).toEqual(['model=opus'])
    choice.model = 'sonnet[1m]'
    await settings.apply()
    choice.model = 'opus'
    await settings.apply()
    expect(asked).toEqual(['model=opus', 'model=opus'])
  })

  test('sets the model of an agent that only lists them', async () => {
    const asked: string[] = []
    const stands: (string | undefined)[] = []
    const settings = createAgentSettings({
      sessionId: 'session',
      offer: sessionOffer({
        models: {
          currentModelId: 'auto',
          availableModels: ['auto', 'pro'].map((modelId) => ({ modelId, name: modelId }))
        }
      }),
      wanted: () => ({ model: 'pro', effort: 'max' }),
      onOffer: ({ model }) => stands.push(model?.current),
      connection: {
        unstable_setSessionModel: async ({ modelId }) => {
          asked.push(modelId)
          return {}
        },
        setSessionConfigOption: () => createDeferred<never>().promise
      }
    })
    await settings.apply()
    expect(asked).toEqual(['pro'])
    expect(stands).toEqual(['auto', 'pro'])
  })
})
