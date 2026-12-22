import { describe, expect, test } from 'bun:test'

import { settingsPath, settingsSectionFromPath } from '@/app/settings/route'

describe('settings addresses', () => {
  test('a section has its own address', () => {
    expect(settingsPath('ai')).toBe('/settings/ai')
    expect(settingsSectionFromPath('/settings/ai')).toBe('ai')
    expect(settingsSectionFromPath('/settings/usage')).toBe('usage')
    expect(settingsSectionFromPath('/settings/server/')).toBe('server')
  })

  test('Settings without a section, or with an unknown one, opens Appearance', () => {
    expect(settingsSectionFromPath('/settings')).toBe('appearance')
    expect(settingsSectionFromPath('/settings/nope')).toBe('appearance')
  })

  test('the former General page leads to Appearance', () => {
    expect(settingsSectionFromPath('/settings/general')).toBe('appearance')
  })

  test('paths outside Settings name no section', () => {
    expect(settingsSectionFromPath('/')).toBeNull()
    expect(settingsSectionFromPath('/share/abc')).toBeNull()
    expect(settingsSectionFromPath('/settings-extra')).toBeNull()
  })
})
