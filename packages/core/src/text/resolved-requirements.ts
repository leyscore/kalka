import { uniq } from 'es-toolkit/array'

import { textFallbackScriptsWithoutCoverage, textNeededFallbackScripts } from './coverage'
import type { FontFallbackScript } from './fallbacks'
import type { GraphFontRequirements } from './requirements'

/**
 * The scripts to load fallbacks for. `treatUnknownCoverageAsMissing` takes them all, for a host
 * that cannot tell which characters a font has.
 */
export function missingGraphFontScripts(
  { texts }: GraphFontRequirements,
  { treatUnknownCoverageAsMissing = false } = {}
): FontFallbackScript[] {
  const scriptsOf = treatUnknownCoverageAsMissing
    ? textFallbackScriptsWithoutCoverage
    : textNeededFallbackScripts
  return uniq(texts.flatMap(scriptsOf))
}
