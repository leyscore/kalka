import { describe, expect, test } from 'bun:test'

import { ref } from 'vue'

import { useSettingsTrail } from '@/app/settings/trail'

function setup() {
  const page = ref('appearance')
  const trail = useSettingsTrail(page, (next) => {
    page.value = next
  })
  return { page, trail }
}

describe('useSettingsTrail', () => {
  test('goes back and forth between the pages opened, and stops at both ends', () => {
    const { page, trail } = setup()
    expect(trail.canGoBack.value).toBe(false)
    trail.goBack()
    expect(page.value).toBe('appearance')

    page.value = 'ai'
    page.value = 'mcp'
    trail.goBack()
    expect(page.value).toBe('ai')
    expect(trail.canGoForward.value).toBe(true)
    trail.goForward()
    expect(page.value).toBe('mcp')
    expect(trail.canGoForward.value).toBe(false)
  })

  test('a page opened after going back replaces what was ahead', () => {
    const { page, trail } = setup()
    page.value = 'ai'
    trail.goBack()
    page.value = 'usage'
    expect(trail.canGoForward.value).toBe(false)
    trail.goBack()
    expect(page.value).toBe('appearance')
  })

  test('an editor that keeps its page keeps the place in the trail', () => {
    const page = ref('appearance')
    const trail = useSettingsTrail(page, () => undefined)
    page.value = 'ai'
    trail.goBack()
    expect(page.value).toBe('ai')
    expect(trail.canGoBack.value).toBe(true)
    expect(trail.canGoForward.value).toBe(false)
  })
})
