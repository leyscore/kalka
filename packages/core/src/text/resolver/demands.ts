import type { FontFallbackScript } from '#core/text/fallbacks'

import type { FontCandidateSource, FontResolutionDemand } from './types'

const FACE_SOURCES: FontCandidateSource[] = ['registered', 'local', 'cache', 'remote']

/** A face's name in keys, the same however it is written. */
const faceKey = (family: string, style: string) =>
  [family.trim(), style].map((part) => part.toLocaleLowerCase()).join(':')

/** A face text is in, from wherever it can be found. */
export function fontFaceDemand(
  family: string,
  style: string,
  characters = ''
): FontResolutionDemand {
  return {
    key: `face:${faceKey(family, style)}`,
    characters,
    candidates: FACE_SOURCES.map((source) => ({ family, style, source }))
  }
}

/** The rest of a web font that came without some characters. */
export function fontRemoteCoverageDemand(
  family: string,
  style: string,
  characters: readonly string[]
): FontResolutionDemand {
  const wanted = [...new Set(characters)].sort().join('')
  return {
    key: `remote-coverage:${faceKey(family, style)}:${wanted}`,
    characters: wanted,
    candidates: [{ family, style, source: 'remote' }]
  }
}

/** Fonts of a script, for characters a text's own fonts lack. */
export function fontCoverageDemand(
  script: FontFallbackScript,
  characters: readonly string[] = []
): FontResolutionDemand {
  const wanted = [...new Set(characters)].sort().join('')
  return {
    key: `coverage:${script}:${wanted}`,
    characters: characters.join(''),
    candidates: [{ family: script, style: 'Regular', source: 'fallback' }]
  }
}
