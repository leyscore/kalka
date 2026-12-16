/**
 * What each version or state of a screen is asked to be. Versions of one request take different
 * looks so they really differ; states show the same screen in the moments it goes through.
 */
export const VERSION_LOOKS = ['classic', 'bold', 'minimal'] as const
export type VersionLook = (typeof VERSION_LOOKS)[number]

export const SCREEN_STATES = ['empty', 'loading', 'error', 'long-text'] as const
export type ScreenState = (typeof SCREEN_STATES)[number]

/** A version that takes parts of others, made from the bar under a set of versions. */
export type VersionTheme = VersionLook | ScreenState | 'mix'

/** How many versions one request can make: the agents that can work in a document at once. */
export const MAX_VERSIONS = VERSION_LOOKS.length

export type VersionCount = 1 | 2 | 3

export function isVersionCount(value: number): value is VersionCount {
  return value === 1 || value === 2 || value === 3
}

/** What the model is told each theme means. English, as every prompt is. */
export const THEME_BRIEFS: Readonly<Record<VersionTheme, string>> = {
  classic:
    'Classic: the clearest, most expected reading of the request. A familiar layout, calm type, the main colour used with restraint. Pick from the style index the style that fits the subject best.',
  bold: 'Bold: a confident, unexpected take. A poster-scale headline, one strong colour field, an asymmetric layout. Pick from the style index a style other than the most obvious one for the subject.',
  minimal:
    'Minimal: as little as the request allows. Generous white space, one typeface, monochrome with a single accent, no decoration. Pick a quiet style from the index when one fits.',
  empty:
    'Empty: the screen before it has any content of its own. Say in one line what will appear here and offer the first action that fills it.',
  loading:
    'Loading: the screen while its content arrives. Skeleton blocks in the shape of the real content, in a light neutral, never a spinner on its own.',
  error:
    'Error: the content could not load. Say what went wrong in plain words, what the person can do, and offer a retry; keep the navigation and the frame of the screen.',
  'long-text':
    'Long text: the same screen filled with the longest realistic content: long names and titles, many items, large numbers such as 999+, so it shows how text wraps and truncates.',
  mix: 'Mix: a new version that takes the parts the person named from the versions they picked, and makes them work as one design.'
}

/** Version letters in order: A is the first version, B the second. */
export function versionLetter(index: number): string {
  return String.fromCharCode(65 + index)
}
