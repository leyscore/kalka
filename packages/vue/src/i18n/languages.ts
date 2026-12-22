import type { ComponentsJSON } from '@nanostores/i18n'

interface Language {
  /** Its name, as its own speakers write it. */
  label: string
  /** Its translations, fetched the first time it is used. English is in the app itself. */
  load?: () => Promise<{ default: ComponentsJSON }>
}

/** Every language of the interface, in the order they are offered. */
export const LANGUAGES = {
  en: { label: 'English' },
  de: { label: 'Deutsch', load: () => import('#vue/i18n/locales/de') },
  es: { label: 'Español', load: () => import('#vue/i18n/locales/es') },
  fr: { label: 'Français', load: () => import('#vue/i18n/locales/fr') },
  it: { label: 'Italiano', load: () => import('#vue/i18n/locales/it') },
  ja: { label: '日本語', load: () => import('#vue/i18n/locales/ja') },
  pl: { label: 'Polski', load: () => import('#vue/i18n/locales/pl') },
  ru: { label: 'Русский', load: () => import('#vue/i18n/locales/ru') },
  'zh-CN': { label: '中文（简体）', load: () => import('#vue/i18n/locales/zh-cn') }
} satisfies Record<string, Language>

export type Locale = keyof typeof LANGUAGES
