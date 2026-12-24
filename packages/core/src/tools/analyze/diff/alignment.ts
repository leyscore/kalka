/**
 * Which items of a reordered list can stay where they are, so that the fewest move: the longest
 * run whose old places still ascend. `oldPlaces` gives each item's place in the old list, or -1
 * for a new item; the answer holds places in the new list.
 */
export function stayingPlaces(oldPlaces: readonly number[]): Set<number> {
  // For each run length, the lowest old place such a run can end on, and each item's run length.
  const lowestEnds: number[] = []
  const runLengths = oldPlaces.map((place) => {
    if (place < 0) return 0
    let low = 0
    let high = lowestEnds.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (lowestEnds[middle] < place) low = middle + 1
      else high = middle
    }
    lowestEnds[low] = place
    return low + 1
  })
  const staying = new Set<number>()
  let wanted = lowestEnds.length
  for (let at = runLengths.length - 1; wanted > 0; at--) {
    if (runLengths[at] !== wanted) continue
    staying.add(at)
    wanted--
  }
  return staying
}
