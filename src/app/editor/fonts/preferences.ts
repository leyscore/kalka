import { useLocalStorage } from '@vueuse/core'

import {
  DEFAULT_WEB_FONT_PROVIDER_SETTINGS,
  WEB_FONT_PROVIDER_IDS,
  type WebFontProviderId
} from '@kalka/core/text'

import { isTauri } from '@/app/tauri/env'

export type FontProviderSettings = Record<WebFontProviderId, boolean>

/** Whether fonts may come from the web at all. The names under which both are saved stay. */
export const onlineFontsEnabled = useLocalStorage('op-online-fonts-enabled', true)
/** The font services that may be asked. */
export const fontProviderSettings = useLocalStorage<FontProviderSettings>(
  'op-font-providers',
  DEFAULT_WEB_FONT_PROVIDER_SETTINGS
)

/** The font services to ask, by the user's choice and by what this app can reach. */
export function allowedFontProviders(): Partial<FontProviderSettings> {
  if (!onlineFontsEnabled.value) return {}
  const allowed: Partial<FontProviderSettings> = {}
  for (const provider of WEB_FONT_PROVIDER_IDS) {
    // Google's list of fonts refuses the pages of other sites.
    const isReachable = provider !== 'google' || isTauri()
    allowed[provider] = isReachable && fontProviderSettings.value[provider]
  }
  return allowed
}
