import { describe, expect, test } from 'bun:test'

import { get, set } from 'es-toolkit/compat'
import { toRaw } from 'vue'

import {
  appPreferences,
  DEFAULT_APP_PREFERENCES as DEFAULTS,
  parseAppPreferences,
  updateAnimationPreference,
  updateCanvasBackground,
  updateDesignCheckPreferences,
  updateRecoveryEnabled,
  updateSnappingPreferences
} from '@/app/settings/preferences/store'

const withDefaultsExcept = (key: string, value: unknown) =>
  set(structuredClone(DEFAULTS), key, value)

describe('what was stored is read', () => {
  test('as the defaults when it is of no use', () => {
    const useless = [undefined, null, 'preferences', 7, [], {}]
    expect(useless.map(parseAppPreferences)).toEqual(useless.map(() => DEFAULTS))
  })

  test.each([
    ['appearance.animations', 'off'],
    ['chat.changePreviewSize', 'large'],
    ['editing.snapping.geometry', false],
    ['designCheck.preset', 'strict'],
    ['onboarding.aiSetup', 'done'],
    ['onboarding.welcome', 'done'],
    ['onboarding.role', 'build'],
    ['code.defaultSource', 'tailwind-jsx']
  ])('with %s %p kept, whatever is wrong beside it', (key, value) => {
    const wrong = {
      appearance: { animations: 'loud' },
      rendering: 'tiled',
      recovery: null,
      code: { defaultSource: 'php' },
      designCheck: { preset: 1 },
      chat: { reasoningDisplay: 'sometimes', maxAgentSteps: 'many' },
      editing: { snapping: { objects: 'yes' } },
      onboarding: { aiSetup: 'later', tour: 'soon', role: 'pilot' }
    }
    expect(parseAppPreferences(set(wrong, key, value))).toEqual(withDefaultsExcept(key, value))
  })

  test('with each rule turned off named once, and nothing else among them', () => {
    const designCheck = { disabledRules: ['contrast', 7, 'contrast', 'spacing'] }
    expect(parseAppPreferences({ designCheck })).toEqual(
      withDefaultsExcept('designCheck.disabledRules', ['contrast', 'spacing'])
    )
  })

  test('with tablet and phone versions only for who asks, whatever 0.2.1 stored for everyone', () => {
    expect(parseAppPreferences({ workflow: { autoResponsive: true } })).toEqual(DEFAULTS)
    expect(DEFAULTS.workflow.agentBreakpoints).toBe(false)
    expect(parseAppPreferences({ workflow: { agentBreakpoints: true } })).toEqual(
      withDefaultsExcept('workflow.agentBreakpoints', true)
    )
  })
})

test('one change after another is stored, each a plain value that can be copied', () => {
  const before = structuredClone(toRaw(appPreferences.value))
  try {
    const changes: [key: string, value: unknown, change: () => void][] = [
      ['appearance.animations', 'off', () => updateAnimationPreference('off')],
      ['recovery.enabled', false, () => updateRecoveryEnabled(false)],
      ['editing.snapping.pixelGrid', false, () => updateSnappingPreferences({ pixelGrid: false })],
      [
        'designCheck.disabledRules',
        ['contrast'],
        () => updateDesignCheckPreferences({ disabledRules: ['contrast'] })
      ],
      ['rendering.canvasBackground', 'document', () => updateCanvasBackground('document')]
    ]
    for (const [, , change] of changes) change()
    const stored = structuredClone(toRaw(appPreferences.value))
    for (const [key, value] of changes) expect(get(stored, key)).toEqual(value)
  } finally {
    appPreferences.value = before
  }
})
