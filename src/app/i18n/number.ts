import { memoize } from 'es-toolkit/function'

import { locale } from '@kalka/vue'

/** Making a format is slow next to using one, and lists show many numbers. */
const formatIn = memoize(
  (language: string) => new Intl.NumberFormat(language, { maximumFractionDigits: 2 })
)

/** Formats for the language chosen in Kalka, which can differ from the browser's. */
export function formatNumber(value: number): string {
  return formatIn(locale.get()).format(value)
}
