import { watch } from 'vue'

import {
  fontManager,
  type FontFamilyOption,
  type FontLoadOptions,
  type LocalFontAccessState
} from '@kalka/core/text'

import { isTauri } from '@/app/tauri/env'
import { tauriFetch } from '@/app/tauri/http'

import {
  downloadedFonts,
  removeDownloadedFonts,
  summarizeDownloadedFonts,
  type DownloadedFontsSummary
} from './downloaded'
import { allowedFontProviders, onlineFontsEnabled } from './preferences'
import { declareSystemFonts, loadSystemFont, systemFonts, type SystemFont } from './system'
import { createWebFontFetch } from './web-fetch'

if ('navigator' in globalThis) fontManager.setFallbackUserAgent(navigator.userAgent)
watch(allowedFontProviders, (providers) => fontManager.setOnlineFontProviders(providers), {
  immediate: true
})
if (!isTauri()) {
  const origin = typeof process === 'undefined' ? globalThis.location.origin : null
  fontManager.setWebFontFetch(createWebFontFetch(globalThis.fetch.bind(globalThis), origin))
}

let hasDesktopSources = false

/** Whether this is the desktop app, which also has the computer's fonts and those downloaded. */
function onDesktop(): boolean {
  if (!isTauri()) return false
  if (!hasDesktopSources) {
    hasDesktopSources = true
    fontManager.setDownloadedFontCache(downloadedFonts)
    fontManager.setWebFontFetch(tauriFetch)
    fontManager.setHostFontLoader(async (family, style) =>
      isTauri() ? loadSystemFont(family, style) : null
    )
  }
  return true
}
onDesktop()

/** Gets the lists of fonts ready as the app starts. */
export function preloadFonts(): void {
  if (onDesktop()) void declareSystemFonts()
  else if (onlineFontsEnabled.value) fontManager.preloadWebFontFamilies()
}

export async function loadFont(
  family: string,
  style = 'Regular',
  options?: FontLoadOptions
): Promise<ArrayBuffer | null> {
  onDesktop()
  return fontManager.loadFont(family, style, options)
}

/** Every family there is to choose from. One installed on the computer counts as such. */
export async function listFamilies(): Promise<FontFamilyOption[]> {
  if (!onDesktop()) return fontManager.listFamilyOptions()
  const [installed, others] = await Promise.all([systemFonts(), fontManager.listFamilyOptions()])
  const families = new Map(others.map((option) => [option.family, option]))
  for (const { family } of installed) families.set(family, { family, source: 'local' })
  return [...families.values()].sort((a, b) => a.family.localeCompare(b.family))
}

/** The fonts of this computer with their styles, which only the desktop app can list. */
export async function listFonts(): Promise<SystemFont[]> {
  return onDesktop() ? systemFonts() : []
}

/** Whether Kalka may use the fonts of this computer; a browser asks the user first. */
export function localFontAccessState(): LocalFontAccessState {
  return onDesktop() ? 'granted' : fontManager.localAccessState()
}

export async function requestLocalFontAccess(): Promise<FontFamilyOption[]> {
  if (!onDesktop()) await fontManager.requestLocalFontAccess()
  return listFamilies()
}

/** What the fonts kept on this computer take. A browser keeps none. */
export async function downloadedFontCacheSummary(): Promise<DownloadedFontsSummary> {
  return onDesktop() ? summarizeDownloadedFonts() : { count: 0, byteLength: 0, updatedAt: null }
}

export async function clearDownloadedFontCache(): Promise<void> {
  if (onDesktop()) await removeDownloadedFonts()
}

/** Downloads the fonts that stand in for others, to have them offline. */
export function predownloadFallbackFonts() {
  return fontManager.ensureFallbackPack()
}
