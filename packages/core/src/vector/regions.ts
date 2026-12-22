import type { VectorNetwork, VectorRegion } from '@kalka/scene-graph'

/** A filled loop goes round at least two segments; what is left of a shorter one encloses nothing. */
const SHORTEST_LOOP = 2

/**
 * The regions after segments moved, merged or went away. Segments that became one count once, and
 * loops and regions that enclose nothing any more are dropped.
 */
export function remapRegions(
  regions: readonly VectorRegion[],
  newIndexes: ReadonlyMap<number, number>
): VectorRegion[] {
  const remapLoop = (loop: readonly number[]): number[] => {
    const kept: number[] = []
    for (const segment of loop) {
      const index = newIndexes.get(segment)
      if (index !== undefined && index !== kept.at(-1)) kept.push(index)
    }
    if (kept.length > 1 && kept[0] === kept.at(-1)) kept.pop()
    return kept
  }
  return regions
    .map((region) => ({
      ...region,
      loops: region.loops.map(remapLoop).filter((loop) => loop.length >= SHORTEST_LOOP)
    }))
    .filter((region) => region.loops.length > 0)
}

/**
 * The regions after a segment was cut in two, `parts` naming the pieces from its start to its end.
 * A loop that runs along the segment backwards meets them the other way round.
 */
export function splitInRegions(
  { regions, segments }: VectorNetwork,
  segmentIndex: number,
  parts: readonly [number, number]
): VectorRegion[] {
  const { end } = segments[segmentIndex]
  const splitLoop = (loop: readonly number[]): number[] =>
    loop.flatMap((index, place) => {
      if (index !== segmentIndex) return [index]
      const next = segments[loop[(place + 1) % loop.length]]
      return end === next.start || end === next.end ? parts : parts.toReversed()
    })
  return regions.map((region) => ({ ...region, loops: region.loops.map(splitLoop) }))
}
