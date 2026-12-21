export interface Suspect<Result> {
  depth: number
  indices: number[]
  result: Result
}

/**
 * Halves a list again and again to find which items make a check fail: a group that passes is
 * dropped whole, and one that fails is reported before its halves are checked.
 */
export async function findSuspects<Result>(
  count: number,
  { maxDepth, minSize }: { maxDepth: number; minSize: number },
  check: (indices: number[], depth: number) => Promise<{ result: Result; suspect: boolean }>
): Promise<Array<Suspect<Result>>> {
  const suspects: Array<Suspect<Result>> = []
  const search = async (start: number, end: number, depth: number): Promise<void> => {
    if (start === end || depth > maxDepth) return
    const indices = Array.from({ length: end - start }, (_, offset) => start + offset)
    const { result, suspect } = await check(indices, depth)
    if (!suspect) return
    suspects.push({ depth, indices, result })
    if (indices.length <= Math.max(1, minSize)) return
    const middle = start + Math.floor(indices.length / 2)
    await search(start, middle, depth + 1)
    await search(middle, end, depth + 1)
  }
  await search(0, count, 0)
  return suspects
}
