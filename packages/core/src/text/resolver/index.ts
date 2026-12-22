import type { FontFallbackScript } from '#core/text/fallbacks'
import { fontManager } from '#core/text/fonts'

import { FontResolver } from './resolver'
import type { FontCandidateSource, FontResolutionLoader } from './types'

export * from './coverage'
export * from './demands'
export * from './resolver'
export * from './types'

const LOADERS: Record<FontCandidateSource, FontResolutionLoader> = {
  registered: async ({ family, style }) => fontManager.isStyleLoaded(family, style),
  local: async ({ family, style }) => (await fontManager.loadLocalFont(family, style)) !== null,
  cache: async ({ family, style }) => (await fontManager.loadCachedFont(family, style)) !== null,
  remote: async ({ family, style }, { characters }) =>
    (await fontManager.loadRemoteFont(family, style, { characters })) !== null,
  fallback: async ({ family }, { characters }) => {
    const script = family as FontFallbackScript
    const families = await fontManager.ensureFallbackPack([script], { characters })
    return (families[script] ?? []).length > 0
  }
}

/** Finds the fonts of text as it is drawn. */
export const fontResolver = new FontResolver((candidate, demand) =>
  LOADERS[candidate.source](candidate, demand)
)
