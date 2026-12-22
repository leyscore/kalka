import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { get, set } from 'es-toolkit/compat'
import { toRaw } from 'vue'

import { allRules } from '@kalka/core/lint'
import { locale, setLocale } from '@kalka/vue'

import { chatThinkingLevel } from '@/app/ai/chat/thinking'
import {
  aiModelSettings,
  modelSettingsSnapshot,
  replaceAIModelSettings,
  type AIModelSettings
} from '@/app/ai/models'
import {
  listAutomationSettings,
  readAutomationSettings as read,
  updateAutomationSettings as update
} from '@/app/settings/automation'
import { appPreferences } from '@/app/settings/preferences/store'
import { getAppTheme, setAppTheme } from '@/app/shell/theme'

type ProviderID = AIModelSettings['connections'][number]['providerID']

/** The models someone set up, each a name and the service it runs on. */
function setUpModels(models: [name: string, providerID: ProviderID][]) {
  replaceAIModelSettings({
    version: 1,
    connections: models.map(([, providerID], index) => ({
      id: `link-${index}`,
      providerID,
      customBaseURL: 'https://private.example.test/v1',
      customAPIType: 'completions',
      credentialProfileId: `sealed-${index}`
    })),
    models: models.map(([name], index) => ({
      id: `model-${index}`,
      name,
      connectionId: `link-${index}`,
      modelID: 'any',
      customModelID: '',
      maxOutputTokens: 4096,
      thinkingLevel: 'default',
      capabilities: ['tools']
    })),
    assignments: { design: 'model-0', team: 'design', review: null, fast: null, vision: null }
  })
}

let putBack: () => void
beforeEach(() => {
  const preferences = structuredClone(toRaw(appPreferences.value))
  const [theme, language, models] = [getAppTheme(), locale.get(), modelSettingsSnapshot()]
  const thinking = chatThinkingLevel.value
  putBack = () => {
    appPreferences.value = preferences
    setAppTheme(theme)
    setLocale(language)
    replaceAIModelSettings(models)
    chatThinkingLevel.value = thinking
  }
  setUpModels([
    ['Main', 'anthropic'],
    ['Second', 'anthropic'],
    ['Agent', 'acp:codex'],
    ['Twin', 'anthropic'],
    ['twin ', 'anthropic']
  ])
})
afterEach(() => putBack())

describe('a client reads', () => {
  test('the theme and the language with the other preferences', () => {
    setAppTheme('light')
    setLocale('de')
    const { appearance, editing } = appPreferences.value
    const settings = read()
    expect(settings.appearance).toEqual({ theme: 'light', language: 'de', ...appearance })
    expect(settings.editing).toEqual(editing)
    expect(settings).not.toHaveProperty('version')
  })

  test('a list of all it may change, each with its value and what it takes', () => {
    const listed = Object.fromEntries(listAutomationSettings().map((entry) => [entry.key, entry]))
    expect(listed['chat.followAgents'].type).toBe('boolean')
    expect(listed['chat.maxAgentSteps'].type).toBe('integer')
    const ids = ['model-0', 'model-1', 'model-2', 'model-3', 'model-4']
    expect(listed['ai.designModel']).toMatchObject({ type: 'choice', value: ids[0], values: ids })
    expect(listed['ai.designModel'].labels).toMatchObject({ 'model-1': 'Second' })

    const settings = read()
    for (const { key, value } of Object.values(listed)) {
      expect(value).toEqual(get(settings, key))
      // What is listed can be sent back as it is.
      update(set({}, key, value))
    }
    expect(read()).toEqual(settings)
  })

  test('nothing secret, nor where to find it', () => {
    const listed = listAutomationSettings()
    expect(JSON.stringify(listed)).not.toMatch(/example\.test|sealed-/)
    const secret = /key|token|secret|credential|password|url|connection/i
    expect(listed.filter(({ key }) => secret.test(key))).toEqual([])
  })
})

describe('a client changes', () => {
  test.each<[key: string, value: unknown]>([
    ['appearance.theme', 'light'],
    ['appearance.theme', 'auto'],
    ['appearance.language', 'fr'],
    ['editing.snapping.pixelGrid', true],
    ['editing.snapping.pixelGrid', false],
    ['chat.maxAgentSteps', 120],
    ['chat.followAgents', false],
    ['rendering.canvasBackground', 'document'],
    ['code.defaultSource', 'tailwind-jsx'],
    ['designCheck.preset', 'strict'],
    ['designCheck.showOnCanvas', false],
    ['designCheck.disabledRules', Object.keys(allRules).slice(0, 2)]
  ])('%s to %p, and nothing beside it', (key, value) => {
    const expected = set(read(), key, value)
    expect(update(set({}, key, value))).toEqual(expected)
    expect(read()).toEqual(expected)
    const inApp = { theme: getAppTheme(), language: locale.get() }
    expect(get({ ...appPreferences.value, appearance: inApp }, key)).toEqual(value)
  })

  test('the model that designs, by its ID or its name', () => {
    const designing = () => aiModelSettings.value.assignments.design
    expect(update({ ai: { designModel: ' second' } }).ai.designModel).toBe('model-1')
    expect(designing()).toBe('model-1')
    update({ ai: { designModel: 'model-3' } })
    expect(designing()).toBe('model-3')
  })

  test('how much that model thinks, from the next message on', () => {
    const ai = { designModel: 'model-1', thinkingLevel: 'high' }
    expect(update({ ai }).ai).toEqual(ai as never)
    expect(chatThinkingLevel.value).toBe('high')
    const levels = aiModelSettings.value.models.map(({ thinkingLevel }) => thinkingLevel)
    expect(levels.slice(0, 2)).toEqual(['default', 'high'])
  })
})

test.each<[key: string, value: unknown, refused?: string]>([
  ['appearance.theme', 'sepia'],
  ['chat.maxAgentSteps', 0],
  ['chat.followAgents', 'yes'],
  ['editing.snapping.grid', true],
  ['designCheck.disabledRules', ['not-a-rule'], 'designCheck.disabledRules.0'],
  ['ai.thinkingLevel', 'maximum'],
  ['ai.designModel', 'Nobody'],
  // Two have this name, so it does not say which.
  ['ai.designModel', 'Twin'],
  // An agent of its own decides how much it thinks.
  ['ai', { designModel: 'model-2', thinkingLevel: 'high' }, 'ai.thinkingLevel'],
  // None of these is for a client to change.
  ['ai.apiKey', 'sk-test'],
  ['ai.connections', []],
  ['credentials', {}],
  ['mcp.enabled', true, 'mcp'],
  ['toolAccess.eval', true, 'toolAccess'],
  ['onboarding.aiSetup', 'done', 'onboarding']
])('%s cannot be %p, and what came with it is not changed either', (key, value, refused = key) => {
  const before = read()
  const patch = set({ recovery: { enabled: !before.recovery.enabled } }, key, value)
  expect(() => update(patch)).toThrow(`Invalid settings at "${refused}"`)
  expect(read()).toEqual(before)
})
