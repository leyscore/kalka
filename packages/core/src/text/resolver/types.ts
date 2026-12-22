import type { FontFamilyStyle } from '@kalka/scene-graph'

/** Where a font may be found; `registered` when it is loaded already. */
export type FontCandidateSource = 'registered' | 'local' | 'cache' | 'remote' | 'fallback'

/** One way to get a font. For `fallback`, the family is the script to load fonts of. */
export interface FontResolutionCandidate extends FontFamilyStyle {
  source: FontCandidateSource
}

/** A font text needs, and the ways to get it, the nearest first. */
export interface FontResolutionDemand {
  /** The same for two demands one answer serves. */
  key: string
  candidates: readonly FontResolutionCandidate[]
  /** The characters it has to draw. */
  characters?: string
}

/** `exhausted` when no candidate had the font; `failed` when one broke before the last. */
export type FontResolutionState = 'idle' | 'loading' | 'loaded' | 'failed' | 'exhausted'

export interface FontResolutionSnapshot {
  key: string
  state: FontResolutionState
  /** The candidate being tried, or the one that settled it. */
  candidate?: FontResolutionCandidate
  error?: unknown
}

/** Says whether a candidate had the font, which is loaded by then. */
export type FontResolutionLoader = (
  candidate: FontResolutionCandidate,
  demand: FontResolutionDemand
) => Promise<boolean>

/** Called once a demand settles, with the layers that were waiting for it. */
export type FontResolutionSettled = (
  snapshot: FontResolutionSnapshot,
  nodeIds: readonly string[]
) => void

/** `progressed` follows each candidate that did not load while later candidates are still tried. */
export type FontResolutionEvent = 'started' | 'progressed' | 'settled' | 'reset'

export type FontResolutionListener = (
  event: FontResolutionEvent,
  snapshot: FontResolutionSnapshot
) => void
