import { computed, ref } from 'vue'

import type { FontFamilyOption, LocalFontAccessState, WebFontProviderId } from '@kalka/core/text'
import { useI18n } from '@kalka/vue'

import {
  clearDownloadedFontCache,
  downloadedFontCacheSummary,
  fontProviderSettings,
  localFontAccessState,
  onlineFontsEnabled,
  predownloadFallbackFonts,
  requestLocalFontAccess,
  type FontProviderSettings
} from '@/app/editor/fonts'
import type { DownloadedFontCacheSummary } from '@/app/editor/fonts/cache'

/** What the settings act on: the app's fonts, or stand-ins in a test. */
export interface FontSettingsActions {
  localFontAccessState: () => LocalFontAccessState
  requestLocalFontAccess: () => Promise<string[] | FontFamilyOption[]>
  downloadedFontCacheSummary: () => Promise<DownloadedFontCacheSummary>
  predownloadFallbackFonts: () => Promise<unknown>
  clearDownloadedFontCache: () => Promise<void>
  onlineFontsEnabled: { value: boolean }
  fontProviderSettings: { value: FontProviderSettings }
}

/** The work under way, during which the buttons wait. */
export type FontSettingsBusyAction = 'access' | 'download' | 'clear' | 'refresh'

const APP_FONTS: FontSettingsActions = {
  localFontAccessState,
  requestLocalFontAccess,
  downloadedFontCacheSummary,
  predownloadFallbackFonts,
  clearDownloadedFontCache,
  onlineFontsEnabled,
  fontProviderSettings
}

const BYTES_PER_MB = 1024 * 1024

/** Where fonts come from: the computer, the web and the fonts already downloaded. */
export function useFontSettings(app: FontSettingsActions = APP_FONTS) {
  const { common, fonts } = useI18n()
  const accessState = ref(app.localFontAccessState())
  const cache = ref<DownloadedFontCacheSummary>({ count: 0, byteLength: 0, updatedAt: null })
  const busyAction = ref<FontSettingsBusyAction | null>(null)
  /** How the last action ended, said under the settings. */
  const status = ref('')

  function readAccess() {
    accessState.value = app.localFontAccessState()
  }

  async function refreshSummary() {
    busyAction.value ??= 'refresh'
    try {
      cache.value = await app.downloadedFontCacheSummary()
      readAccess()
    } finally {
      if (busyAction.value === 'refresh') busyAction.value = null
    }
  }

  /** Runs one action and says how it ended, in the language in use by then. */
  async function run(
    action: FontSettingsBusyAction,
    work: () => Promise<void>,
    outcome: Record<'done' | 'failed', () => string>
  ) {
    busyAction.value = action
    status.value = ''
    try {
      await work()
      status.value = outcome.done()
    } catch {
      status.value = outcome.failed()
    } finally {
      busyAction.value = null
    }
  }

  async function askAccess() {
    try {
      await app.requestLocalFontAccess()
    } finally {
      readAccess()
    }
  }

  const requestAccess = () =>
    run('access', askAccess, {
      done: () => fonts.value.localFontAccessEnabled,
      failed: () => fonts.value.localFontAccessNotGranted
    })

  const downloadFallbacks = () =>
    run('download', () => app.predownloadFallbackFonts().then(refreshSummary), {
      done: () => fonts.value.fallbackDownloaded,
      failed: () => fonts.value.fallbackDownloadFailed
    })

  const clearCache = () =>
    run('clear', () => app.clearDownloadedFontCache().then(refreshSummary), {
      done: () => fonts.value.downloadedFontCacheCleared,
      failed: () => fonts.value.downloadedFontCacheClearFailed
    })

  function setOnlineFontsEnabled(enabled: boolean) {
    app.onlineFontsEnabled.value = enabled
    const { onlineFontProvidersDisabled, onlineFontProvidersEnabled } = fonts.value
    status.value = enabled ? onlineFontProvidersEnabled : onlineFontProvidersDisabled
  }

  function setFontProviderEnabled(provider: WebFontProviderId, enabled: boolean) {
    app.fontProviderSettings.value = { ...app.fontProviderSettings.value, [provider]: enabled }
    const say = enabled ? fonts.value.providerEnabled : fonts.value.providerDisabled
    status.value = say({ provider })
  }

  return {
    accessState,
    accessStateLabel: computed(() => {
      const { denied, enabled, notRequested, unavailable } = common.value
      return { granted: enabled, denied, unsupported: unavailable, prompt: notRequested }[
        accessState.value
      ]
    }),
    canRequestLocalFonts: computed(() => ['prompt', 'denied'].includes(accessState.value)),
    busyAction,
    status,
    cacheCount: computed(() => cache.value.count),
    cacheSize: computed(() => {
      const { byteLength } = cache.value
      return byteLength === 0 ? '0 MB' : `${(byteLength / BYTES_PER_MB).toFixed(1)} MB`
    }),
    cacheUpdatedLabel: computed(() => {
      const { updatedAt } = cache.value
      return updatedAt === null ? common.value.never : new Date(updatedAt).toLocaleDateString()
    }),
    onlineFontsEnabled: computed(() => app.onlineFontsEnabled.value),
    fontProviderSettings: computed(() => app.fontProviderSettings.value),
    clearCache,
    downloadFallbacks,
    refreshSummary,
    requestAccess,
    setOnlineFontsEnabled,
    setFontProviderEnabled
  }
}
