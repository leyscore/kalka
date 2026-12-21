import { uniq } from 'es-toolkit/array'

import { DEFAULT_INTER_VERSION, type InterVersion } from '@kalka/scene-graph'

import { ResourceCache } from '#core/cache/resource'
import { DEFAULT_FONT_FAMILY } from '#core/constants'
import { fontManager, weightToStyle } from '#core/text/fonts'
import { fontFamilyKey } from '#core/text/inter'

const MAX_FAMILY_LISTS = 256

/** The lists already made, so a family list keeps one identity however often it is asked for. */
const familyLists = new ResourceCache<string, string[]>({ maxEntries: MAX_FAMILY_LISTS })

export interface FontFallbacks {
  /** The family text falls back to first, the document's Inter as Kalka loads it. */
  inter: string
  arabic: readonly string[]
  cjk: readonly string[]
  symbols: readonly string[]
}

/** The fallbacks loaded so far, for a document using `interVersion`. */
export function loadedFontFallbacks(
  interVersion: InterVersion = DEFAULT_INTER_VERSION
): FontFallbacks {
  return {
    inter: fontFamilyKey(DEFAULT_FONT_FAMILY, interVersion),
    arabic: fontManager.getArabicFallbackFamilies(),
    cjk: fontManager.getCJKFallbackFamilies(),
    symbols: fontManager.getSymbolFallbackFamilies()
  }
}

/** The families text in `family` tries in order, under the names the renderer knows them by. */
export function resolveParagraphFontFamilies(
  family: string,
  style: string,
  { inter, arabic, cjk, symbols }: FontFallbacks = loadedFontFallbacks()
): string[] {
  const scripts = [...arabic, ...cjk, ...symbols]
  // Inter 4 stays last before the script fallbacks: it is always loaded, so a glyph the
  // document's Inter 3.19 lacks, or a style of it not loaded yet, still draws.
  const families = uniq([
    fontManager.renderFamily(family, style),
    inter,
    DEFAULT_FONT_FAMILY,
    ...scripts.map((script) => fontManager.renderFamily(script, 'Regular'))
  ])
  const key = families.join('\0')
  const known = familyLists.peek(key)
  if (known) return known
  familyLists.set(key, families)
  return families
}

/** Resolves the families of each run of one paragraph, reading the fallbacks only once. */
export function paragraphFontFamilyResolver(interVersion: InterVersion = DEFAULT_INTER_VERSION) {
  const fallbacks = loadedFontFallbacks(interVersion)
  return (family: string, weight: number, italic = false) =>
    resolveParagraphFontFamilies(
      fontFamilyKey(family, interVersion),
      weightToStyle(weight, italic),
      fallbacks
    )
}
