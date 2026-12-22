import { expect, test } from 'bun:test'

import { stayingPlaces } from '#core/tools/analyze/diff/alignment'

/** The most items any ascending choice keeps, by trying them all. */
function mostStaying(oldPlaces: number[]): number {
  const longest = (at: number, above: number): number => {
    if (at === oldPlaces.length) return 0
    const skipped = longest(at + 1, above)
    const place = oldPlaces[at]
    return place > above ? Math.max(skipped, 1 + longest(at + 1, place)) : skipped
  }
  return longest(0, -1)
}

function permutations(items: number[]): number[][] {
  if (items.length === 0) return [[]]
  return items.flatMap((item, at) =>
    permutations(items.toSpliced(at, 1)).map((rest) => [item, ...rest])
  )
}

test('keeps as many items in place as any order allows', () => {
  for (const order of permutations([0, 1, 2, 3, 4, 5])) {
    // The sixth place stands for a new item, which never stays.
    const oldPlaces = order.map((place) => (place === 5 ? -1 : place))
    const kept = [...stayingPlaces(oldPlaces)].toSorted((a, b) => a - b)
    const places = kept.map((at) => oldPlaces[at])
    expect(places).toEqual(places.filter((place, at) => place > (places[at - 1] ?? -1)))
    expect(kept).toHaveLength(mostStaying(oldPlaces))
  }
})

test('keeps nothing of an empty or all-new list', () => {
  expect(stayingPlaces([]).size).toBe(0)
  expect(stayingPlaces([-1, -1]).size).toBe(0)
})
