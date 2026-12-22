import { orderBy } from 'es-toolkit/array'

/** How often each value occurs, the most frequent first and ties in the order they were met. */
export function tally<Value>(values: Iterable<Value>): Array<[value: Value, count: number]> {
  const counts = new Map<Value, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return orderBy([...counts], [([, count]) => count], ['desc'])
}
