import { uniq } from 'es-toolkit/array'

/** The files of every request, whatever its text. */
const ALPHABET_SUBSETS = [
  'latin',
  'latin-ext',
  'vietnamese',
  'cyrillic',
  'cyrillic-ext',
  'greek',
  'greek-ext'
]

/** The files font services split other scripts into, by the characters that need them. */
const SCRIPT_SUBSETS: ReadonlyArray<[characters: RegExp, subsets: string[]]> = [
  [/\p{Script=Arabic}/u, ['arabic']],
  [/\p{Script=Hangul}/u, ['korean']],
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, ['japanese']],
  [/\p{Script=Han}/u, ['chinese-simplified', 'chinese-traditional', 'japanese']]
]

/** Each character of a text once, in order, so texts using the same ones compare equal. */
export function normalizedCoverageText(text: string): string {
  return uniq(Array.from(text)).sort().join('')
}

/** The subsets of a family that draw `text`, as font services name them. */
export function webFontSubsetsForText(text: string): string[] {
  const scripts = SCRIPT_SUBSETS.filter(([characters]) => characters.test(text))
  return uniq([...ALPHABET_SUBSETS, ...scripts.flatMap(([, subsets]) => subsets)])
}
