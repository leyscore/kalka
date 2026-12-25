import { difference } from 'es-toolkit'

import { mixesScripts, placeholdersIn, readsTheSame } from './text.ts'

/** The messages of a namespace by key. The English ones can be templates and plural forms. */
export type Messages = Record<string, unknown>

export interface Locale {
  /** The name of the folder of the locale. */
  name: string
  /** The names of the files in it. */
  files: string[]
  /** The content of the JSON files, by name without the extension. */
  messages: Map<string, Messages>
}

export interface Review {
  errors: string[]
  /** Messages that are the same as in English, such as `fr:files.export`. */
  identical: string[]
  /** Messages that mix Latin letters with Chinese or Japanese. */
  mixed: string[]
  translated: number
  total: number
}

const INDEX = 'index.ts'

/** Locales in which Latin letters stand out. */
const OTHER_SCRIPTS = new Set(['ja', 'zh-cn'])

/** Names of files that differ from their namespace. */
const FILE_NAMES = new Map([
  ['appComponents', 'app-components'],
  ['designCheck', 'design-check'],
  ['variableTypes', 'variable-types']
])

function englishText(message: unknown): string | undefined {
  // A message with parameters keeps its text under `input`.
  const text =
    typeof message === 'object' && message !== null && 'input' in message ? message.input : message
  return typeof text === 'string' ? text : undefined
}

function missingAndExtra(expected: string[], actual: string[], label: (it: string) => string) {
  return [
    ...difference(expected, actual).map((it) => `missing: ${label(it)}`),
    ...difference(actual, expected).map((it) => `extra: ${label(it)}`)
  ]
}

/** Compares a locale with the English messages, by namespace. */
export function reviewLocale(locale: Locale, english: Record<string, Messages>): Review {
  const fileOf = (namespace: string) => FILE_NAMES.get(namespace) ?? namespace
  const files = [INDEX, ...Object.keys(english).map((it) => `${fileOf(it)}.json`)]
  const review: Review = {
    errors: missingAndExtra(files, locale.files, (it) => `${locale.name}/${it}`),
    identical: [],
    mixed: [],
    translated: 0,
    total: 0
  }

  for (const [namespace, sources] of Object.entries(english)) {
    const translations = locale.messages.get(fileOf(namespace))
    if (!translations) continue
    const id = (key: string) => `${locale.name}:${namespace}.${key}`
    review.errors.push(...missingAndExtra(Object.keys(sources), Object.keys(translations), id))

    for (const [key, message] of Object.entries(sources)) {
      const source = englishText(message)
      const translation = translations[key]
      if (source === undefined || typeof translation !== 'string') continue

      review.total++
      const [expected, actual] = [source, translation].map((it) => placeholdersIn(it).join(', '))
      if (expected !== actual)
        review.errors.push(`${id(key)}: placeholders differ from source (${expected} != ${actual})`)
      if (OTHER_SCRIPTS.has(locale.name) && mixesScripts(translation)) review.mixed.push(id(key))
      if (readsTheSame(source, translation)) review.identical.push(id(key))
      else review.translated++
    }
  }
  return review
}

/** What a list of accepted messages must be: exactly the ones that need it. */
export function acceptedErrors(
  found: string[],
  accepted: string[],
  { problem, list }: { problem: string; list: string }
): string[] {
  return [
    ...difference(found, accepted).map((id) => `${id}: ${problem}`),
    ...difference(accepted, found).map((id) => `${id}: stale ${list} entry`)
  ]
}
