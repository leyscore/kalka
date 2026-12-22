import type { SceneNode } from '../types'

interface Alignment<Place extends string> {
  /** The keyword for a place, or undefined where CSS should say nothing. */
  write(place: Place): string | undefined
  read(keyword: string | undefined): Place
}

/**
 * Names the CSS keywords of each place: the first is written, and all are read. `unset` is what a
 * missing keyword, or one with no place of its own, reads as.
 */
function alignment<Place extends string>(
  unset: Place,
  places: ReadonlyArray<readonly [Place, ...string[]]>
): Alignment<Place> {
  const written = new Map(places.map(([place, keyword]) => [place, keyword]))
  const read = new Map(
    places.flatMap(([place, ...keywords]) => keywords.map((keyword) => [keyword, place] as const))
  )
  return {
    write: (place) => written.get(place),
    read: (keyword = '') => read.get(keyword) ?? unset
  }
}

/** `justify-content`. A flexbox packs its children at the start by itself. */
export const mainAxis = alignment<SceneNode['primaryAxisAlign']>('MIN', [
  ['CENTER', 'center'],
  ['MAX', 'flex-end', 'end'],
  ['SPACE_BETWEEN', 'space-between']
])

/**
 * `align-items`. Start is written, since a flexbox stretches its children by itself, and one that
 * hugs its content in auto layout keeps its size.
 */
export const crossAxis = alignment<SceneNode['counterAxisAlign']>('MIN', [
  ['MIN', 'flex-start'],
  ['CENTER', 'center'],
  ['MAX', 'flex-end', 'end'],
  ['STRETCH', 'stretch'],
  ['BASELINE', 'baseline']
])

/** `align-self`, for one child. */
export const ownCrossAxis = alignment<SceneNode['layoutAlignSelf']>('AUTO', [
  ['MIN', 'flex-start', 'start'],
  ['CENTER', 'center'],
  ['MAX', 'flex-end', 'end'],
  ['STRETCH', 'stretch'],
  ['BASELINE', 'baseline']
])

/** `justify-self`, a child's place across its grid cell. */
export const acrossCell = alignment<SceneNode['gridChildHorizontalAlign']>('AUTO', [
  ['MIN', 'start', 'flex-start', 'left'],
  ['CENTER', 'center'],
  ['MAX', 'end', 'flex-end', 'right']
])
