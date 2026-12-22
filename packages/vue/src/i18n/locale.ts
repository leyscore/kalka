import { mapValues } from 'es-toolkit/object'
import { atom, computed } from 'nanostores'

import { LANGUAGES, type Locale } from '#vue/i18n/languages'

export type { Locale } from '#vue/i18n/languages'
export type TranslatedLocale = Exclude<Locale, 'en'>

const CHOICE_KEY = 'kalka-locale'

export const AVAILABLE_LOCALES = Object.keys(LANGUAGES) as readonly Locale[]
export const TRANSLATED_LOCALES = AVAILABLE_LOCALES.filter((code) => code !== 'en')
export const LOCALE_LABELS: Record<Locale, string> = mapValues(LANGUAGES, ({ label }) => label)
/** The folder each language's translations are in. */
export const LOCALE_DIR_NAMES = Object.fromEntries(
  TRANSLATED_LOCALES.map((code) => [code, code.toLowerCase()])
) as Record<TranslatedLocale, string>

/** The first language of a reader's list that the interface has, for any region but its own. */
export function resolveBrowserLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    const wanted = language.toLowerCase()
    const [family] = wanted.split('-')
    const offered = (code: string) => AVAILABLE_LOCALES.find((it) => it.toLowerCase() === code)
    const found = offered(wanted) ?? offered(family)
    if (found) return found
  }
  return 'en'
}

function browserLocale(): Locale {
  if (typeof navigator === 'undefined') return 'en'
  // Some embedded browsers name one language and no list.
  const { languages, language } = navigator as Partial<Navigator>
  return resolveBrowserLocale(languages?.length ? languages : [language ?? ''])
}

/** Where the choice is kept: nowhere outside a browser, whose `localStorage` can be a stub. */
function choices(): Storage | undefined {
  const storage = Reflect.get(globalThis, 'localStorage') as Partial<Storage> | undefined
  return storage?.getItem && storage.setItem ? (storage as Storage) : undefined
}

function savedChoice(): Locale | undefined {
  const saved = choices()?.getItem(CHOICE_KEY)
  return AVAILABLE_LOCALES.find((code) => code === saved)
}

/** The language the reader chose, when they did. */
export const localeSetting = atom(savedChoice())

/** The language in use: the one chosen, or else the browser's. */
export const locale = computed(localeSetting, (chosen): Locale => chosen ?? browserLocale())

export function setLocale(code: Locale) {
  localeSetting.set(code)
  choices()?.setItem(CHOICE_KEY, code)
}
