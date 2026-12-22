import { createI18n } from '@nanostores/i18n'

import { LANGUAGES } from '#vue/i18n/languages'
import { locale, type Locale } from '#vue/i18n/locale'

/** Makes the store of a domain's words from their English, which stands in for what is missing. */
export const i18n = createI18n<Locale, 'en'>(locale, {
  baseLocale: 'en',
  async get(code) {
    const language = LANGUAGES[code]
    return 'load' in language ? (await language.load()).default : {}
  }
})
