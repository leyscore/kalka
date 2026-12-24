import type { FontFamilyStyle } from '@kalka/scene-graph'

import type { FontFallbackScript } from '#core/text/fallbacks'

import type { FontCandidateSource, FontResolutionDemand } from './types'

const FACE_SOURCES: FontCandidateSource[] = ['registered', 'local', 'cache', 'remote']

/** A face's name in keys, the same however it is written. */
const faceKey = ({ family, style }: FontFamilyStyle) =>
  [family.trim(), style].map((part) => part.toLocaleLowerCase()).join(':')

/** Each character once, in an order of its own, for a key. */
const distinct = (characters: readonly string[]) => [...new Set(characters)].sort().join('')

/** A face text is in, from wherever it can be found. */
export const fontFaceDemand = (face: FontFamilyStyle, characters = ''): FontResolutionDemand => ({
  key: `face:${faceKey(face)}`,
  characters,
  candidates: FACE_SOURCES.map((source) => ({ ...face, source }))
})

/** The rest of a web font that came without some characters. */
export function fontRemoteCoverageDemand(
  face: FontFamilyStyle,
  lacked: readonly string[]
): FontResolutionDemand {
  const characters = distinct(lacked)
  return {
    key: `remote-coverage:${faceKey(face)}:${characters}`,
    characters,
    candidates: [{ ...face, source: 'remote' }]
  }
}

/** Fonts of a script, for characters a text's own fonts lack. */
export const fontCoverageDemand = (
  script: FontFallbackScript,
  characters: readonly string[] = []
): FontResolutionDemand => ({
  key: `coverage:${script}:${distinct(characters)}`,
  characters: characters.join(''),
  candidates: [{ family: script, style: 'Regular', source: 'fallback' }]
})
