import { expect, test } from 'bun:test'

import { resolveBrowserLocale } from '#vue/i18n/locale'

test.each([
  ['the first language wins', 'it-IT en-US', 'it'],
  ['even if a later one is an exact match', 'en-US it-IT it es-ES es en', 'en'],
  ['a region that is translated is kept', 'zh-CN en-US', 'zh-CN'],
  ['however it is written', 'ZH-cn en-US', 'zh-CN'],
  ['another region of the same language does not do', 'zh-TW fr-CA', 'fr'],
  ['a language that is not translated gives English', 'ko-KR', 'en']
])('%s: %s gives %s', (_, languages, locale) => {
  expect<string>(resolveBrowserLocale(languages.split(' '))).toBe(locale)
})
