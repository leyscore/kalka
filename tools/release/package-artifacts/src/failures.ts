import { mapAsync } from 'es-toolkit'

function asError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(String(reason))
}

/** Throws every failure at once, or nothing when there is none. */
export function reportFailures(failures: Error[], separator = '\n'): void {
  if (failures.length === 0) return
  throw new AggregateError(failures, failures.map(({ message }) => message).join(separator))
}

/**
 * Runs `task` on every item, `limit` at a time, and only then reports what failed: nothing is
 * still writing to a folder that the caller removes once this settles.
 */
export async function settleAll<Item, Result>(
  items: readonly Item[],
  task: (item: Item) => Promise<Result>,
  { limit = items.length, separator = '\n' } = {}
): Promise<Result[]> {
  const failures = new Map<number, Error>()
  const results: Result[] = []
  await mapAsync(
    [...items.entries()],
    async ([index, item]) => {
      try {
        results[index] = await task(item)
      } catch (reason) {
        failures.set(index, asError(reason))
      }
    },
    { concurrency: Math.max(1, limit) }
  )
  const inOrder = [...failures].sort(([one], [other]) => one - other)
  reportFailures(
    inOrder.map(([, failure]) => failure),
    separator
  )
  return results
}
