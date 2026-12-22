import type { CharacterStyleOverride } from '@kalka/scene-graph'

import { DEFAULT_FONT_FAMILY } from '#core/constants'

import { cjkFallbackScriptForLanguage, type FontFallbackScript } from './fallbacks'
import { weightToStyle } from './font/style'
import { fontGlyphCoverageSync } from './opentype'
import type { FontText } from './requirements'
import { fontFallbackScriptForCharacter } from './script'

export * from './script'

interface ScriptCharacter {
  character: string
  script: FontFallbackScript
  /** Whether nothing but the character says which Chinese it is. */
  guessed: boolean
  /** The style the character is in, beside the layer's own. */
  style: CharacterStyleOverride
}

/** The characters of a text that fonts often lack, with the script each falls back to. */
function* scriptCharacters(node: FontText): Generator<ScriptCharacter> {
  if (node.type !== 'TEXT') return
  let offset = 0
  for (const character of node.text) {
    const at = offset
    offset += character.length
    if (!fontFallbackScriptForCharacter(character)) continue
    const run = node.styleRuns.find(({ start, length }) => at >= start && at < start + length)
    const style = run?.style ?? {}
    const language = style.textLanguage ?? node.textLanguage
    const script = fontFallbackScriptForCharacter(character, language)
    if (!script) continue
    const chinese = script === 'cjk-sc' || script === 'cjk-tc'
    const guessed = chinese && !cjkFallbackScriptForLanguage(language)
    yield { character, script, guessed, style }
  }
}

/** Every script a text may need a fallback for, whether or not its own fonts have it. */
export function textFallbackScriptsWithoutCoverage(node: FontText): FontFallbackScript[] {
  return [...new Set(Array.from(scriptCharacters(node), ({ script }) => script))]
}

/**
 * The scripts whose glyphs a text's own fonts are known to lack. A font that is not loaded, or
 * cannot be read, is taken to have them: CanvasKit may draw with it all the same.
 */
export function textNeededFallbackScripts(node: FontText): FontFallbackScript[] {
  const scripts = new Set<FontFallbackScript>()
  const guesses = new Set<FontFallbackScript>()
  for (const { character, script, guessed, style } of scriptCharacters(node)) {
    const family = style.fontFamily ?? (node.fontFamily || DEFAULT_FONT_FAMILY)
    const { fontWeight = node.fontWeight, italic = node.italic } = style
    const face = { family, style: weightToStyle(fontWeight, italic) }
    const coverage = fontGlyphCoverageSync(face, character)
    if (coverage === 'missing') (guessed ? guesses : scripts).add(script)
  }
  // One Traditional character says the ones both ways of writing share are Traditional too.
  if (guesses.size > 0) scripts.add(guesses.has('cjk-tc') ? 'cjk-tc' : 'cjk-sc')
  return [...scripts]
}
