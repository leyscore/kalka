import type { SceneNode } from '@kalka/scene-graph'

import { cjkFallbackScriptForLanguage, SYMBOL_CHAR_RE, type FontFallbackScript } from './fallbacks'
import { isTraditionalChinese } from './traditional-chinese'

const HAN = /\p{Script=Han}/u

/** The characters of the scripts one look tells, whatever the text's language. */
const SCRIPTS: ReadonlyArray<[characters: RegExp, script: FontFallbackScript]> = [
  [/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/u, 'arabic'],
  [/[\uac00-\ud7af]/u, 'cjk-kr'],
  [/[\u3040-\u30ff]/u, 'cjk-jp'],
  [SYMBOL_CHAR_RE, 'symbols']
]

/**
 * The script a character needs another font for when its own lacks it, or null for one any font
 * may have. Han characters are drawn as the text's language writes them, or else in the Chinese
 * they are written in.
 */
export function fontFallbackScriptForCharacter(
  character: string,
  language?: string | null
): FontFallbackScript | null {
  // Below the first script are the letters and punctuation of most text.
  if (character < '\u0600') return null
  const script = SCRIPTS.find(([characters]) => characters.test(character))?.[1]
  if (script) return script
  if (!HAN.test(character)) return null
  const inChinese = isTraditionalChinese(character) ? 'cjk-tc' : 'cjk-sc'
  return cjkFallbackScriptForLanguage(language) ?? inChinese
}

/** The language of the character at `offset` in a layer's text, when it is set. */
export function textLanguageAt(
  { styleRuns, textLanguage }: Pick<SceneNode, 'styleRuns' | 'textLanguage'>,
  offset: number
): string | null {
  const run = styleRuns.find(({ start, length }) => offset >= start && offset < start + length)
  return run?.style.textLanguage ?? textLanguage
}
