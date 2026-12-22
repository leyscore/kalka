import { describe, expect, test } from 'bun:test'

import type { LocalFontAccessState } from '@kalka/core/text'
import { DEFAULT_WEB_FONT_PROVIDER_SETTINGS } from '@kalka/core/text'

import { useFontSettings } from '@/components/font-settings/use'

const MB = 1024 * 1024
const NOTHING = { count: 0, byteLength: 0, updatedAt: null }

/** The font settings of an app that keeps two fonts, and in which the actions can fail. */
function fontSettings() {
  const app = {
    access: 'prompt' as LocalFontAccessState,
    kept: { count: 2, byteLength: 1.5 * MB, updatedAt: Date.UTC(2026, 0, 15) as number | null },
    fails: false
  }
  const act = async (change: () => void) => {
    if (app.fails) throw new Error('No')
    change()
  }
  const settings = useFontSettings({
    localFontAccessState: () => app.access,
    requestLocalFontAccess: async () => {
      await act(() => (app.access = 'granted'))
      return []
    },
    downloadedFontCacheSummary: async () => app.kept,
    predownloadFallbackFonts: () =>
      act(() => (app.kept = { count: 3, byteLength: 3 * MB, updatedAt: null })),
    clearDownloadedFontCache: () => act(() => (app.kept = NOTHING)),
    onlineFontsEnabled: { value: true },
    fontProviderSettings: { value: { ...DEFAULT_WEB_FONT_PROVIDER_SETTINGS } }
  })
  const shown = () => {
    const { cacheCount, cacheSize, cacheUpdatedLabel } = settings
    return [cacheCount.value, cacheSize.value, cacheUpdatedLabel.value]
  }
  return { app, settings, shown }
}

test('the settings tell how many fonts are kept, their size and since when', async () => {
  const { app, settings, shown } = fontSettings()
  await settings.refreshSummary()
  expect(shown()).toEqual([2, '1.5 MB', new Date(Date.UTC(2026, 0, 15)).toLocaleDateString()])
  expect(settings.busyAction.value).toBeNull()
  app.kept = NOTHING
  await settings.refreshSummary()
  expect(shown()).toEqual([0, '0 MB', 'Never'])
})

test('the fonts of the computer can be asked for until they are given', async () => {
  const { settings } = fontSettings()
  const { accessStateLabel, canRequestLocalFonts, requestAccess, status } = settings
  expect([accessStateLabel.value, canRequestLocalFonts.value]).toEqual(['Not requested', true])
  await requestAccess()
  expect([accessStateLabel.value, canRequestLocalFonts.value]).toEqual(['Enabled', false])
  expect(status.value).toBe('Kalka can now use your local fonts.')
})

describe('the fonts that are kept', () => {
  test('are more after a download', async () => {
    const { settings, shown } = fontSettings()
    await settings.downloadFallbacks()
    expect(shown()).toEqual([3, '3.0 MB', 'Never'])
    expect(settings.status.value).toBe('Fallback fonts downloaded.')
  })

  test('are none once deleted', async () => {
    const { settings, shown } = fontSettings()
    await settings.clearCache()
    expect(shown()).toEqual([0, '0 MB', 'Never'])
    expect(settings.status.value).toBe('The downloaded fonts were deleted.')
  })
})

test('an action holds the buttons while it runs, also if it fails, and says so', async () => {
  const { app, settings } = fontSettings()
  app.fails = true
  const asking = settings.requestAccess()
  expect(settings.busyAction.value).toBe('access')
  await asking
  expect(settings.busyAction.value).toBeNull()
  expect(settings.status.value).toBe('Kalka wasn’t allowed to use your local fonts.')
})
