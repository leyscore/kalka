import { describe, expect, test } from 'bun:test'

import { ResourceCache, type ResourceCacheOptions } from '#core/cache/resource'

interface Sheet {
  name: string
  pages: number
}

const sheet = (name: string, pages = 1): Sheet => ({ name, pages })

/** A shelf of sheets that writes down what it lets go of, and why. */
function shelf(limits: ResourceCacheOptions<string, Sheet>) {
  const gone: string[] = []
  const cache = new ResourceCache<string, Sheet>({
    weight: ({ pages }) => pages,
    dispose: ({ name }, key, reason) => gone.push(`${name} at ${key}: ${reason}`),
    ...limits
  })
  return { cache, gone, kept: () => [...cache].map(([, { name }]) => name) }
}

describe('what a full cache lets go of', () => {
  test('is what was asked for the longest ago', () => {
    const { cache, gone, kept } = shelf({ maxEntries: 3 })
    const cover = sheet('cover')
    cache.set('a', cover)
    cache.set('b', sheet('index'))
    cache.set('c', sheet('notes'))
    expect(cache.get('a')).toBe(cover)
    // Looking without asking does not count.
    expect([cache.peek('b')?.name, cache.has('b'), kept().length]).toEqual(['index', true, 3])
    cache.set('d', sheet('maps'))
    expect([gone, kept()]).toEqual([['index at b: evict'], ['cover', 'notes', 'maps']])
    expect([cache.get('b'), cache.peek('b')]).toEqual([undefined, undefined])
  })

  test('is as much as the new one needs, and nothing for one too heavy to keep', () => {
    const { cache, gone, kept } = shelf({ maxEntries: 9, maxWeight: 12 })
    for (const name of ['a', 'b', 'c']) cache.set(name, sheet(name, 4))
    expect(cache.set('d', sheet('d', 13))).toBe(false)
    expect(cache.set('a', sheet('heavy', 13))).toBe(false)
    expect([gone, cache.weight]).toEqual([[], 12])
    expect(cache.set('d', sheet('d', 7))).toBe(true)
    expect([kept(), cache.weight]).toEqual([['c', 'd'], 11])
    // Something without any weight only takes a place.
    cache.set('e', sheet('e', 0))
    expect([cache.size, cache.weight]).toEqual([3, 11])
  })

  test('adds up to the largest whole numbers', () => {
    const { cache, kept } = shelf({ maxWeight: Number.MAX_SAFE_INTEGER })
    cache.set('huge', sheet('huge', Number.MAX_SAFE_INTEGER - 1))
    cache.set('one', sheet('one', 1))
    cache.set('two', sheet('two', 1))
    expect([kept(), cache.weight]).toEqual([['one', 'two'], 2])
  })
})

describe('letting go', () => {
  test('happens once for each, with the reason', () => {
    const { cache, gone } = shelf({ maxEntries: 4 })
    cache.set('a', sheet('old'))
    cache.set('a', sheet('new'))
    cache.set('b', sheet('other'))
    expect([cache.delete('b'), cache.delete('b')]).toEqual([true, false])
    cache.clear()
    cache.clear()
    expect(gone).toEqual(['old at a: replace', 'other at b: delete', 'new at a: clear'])
    expect([cache.size, cache.weight]).toEqual([0, 0])
  })

  test('spares a value put back in its place, which is weighed again', () => {
    const { cache, gone } = shelf({ maxWeight: 10 })
    const growing = sheet('growing', 3)
    cache.set('a', growing)
    growing.pages = 8
    cache.set('a', growing)
    expect([cache.weight, gone]).toEqual([8, []])
  })

  test('is over when it is heard of, so that a new value can be put in at once', () => {
    let refill = true
    const cache: ResourceCache<string, number> = new ResourceCache({
      maxEntries: 1,
      dispose: () => {
        expect(cache.size).toBe(0)
        if (refill) cache.set('next', 2)
        refill = false
      }
    })
    cache.set('first', 1)
    cache.clear()
    expect([...cache]).toEqual([['next', 2]])
  })

  test('goes on when one of them fails', () => {
    const tried: number[] = []
    const cache = new ResourceCache<string, number>({
      maxEntries: 5,
      dispose: (value) => {
        tried.push(value)
        if (value < 3) throw new Error(`Stuck: ${value}`)
      }
    })
    for (const value of [1, 2, 3]) cache.set(`${value}`, value)
    expect(() => cache.clear()).toThrow(AggregateError)
    expect([tried, cache.size]).toEqual([[1, 2, 3], 0])
    expect(cache.set('4', 4)).toBe(true)
  })

  test('can happen while the values are being read', () => {
    const { cache, kept } = shelf({ maxEntries: 6 })
    for (const name of 'abcdef') cache.set(name, sheet(name))
    for (const [key] of cache) if ('ace'.includes(key)) cache.delete(key)
    expect(kept()).toEqual(['b', 'd', 'f'])
    expect([...cache.values()].map(({ name }) => name)).toEqual(['b', 'd', 'f'])
  })
})

test('a cache needs a limit it can keep to', () => {
  const limits = [
    {},
    { maxEntries: -3 },
    { maxEntries: 2.5 },
    { maxWeight: 9.9 },
    { maxWeight: Number.NaN }
  ]
  for (const limit of limits) expect(() => new ResourceCache(limit)).toThrow(RangeError)
  expect(new ResourceCache<string, number>({ maxEntries: 0 }).set('a', 1)).toBe(false)

  const { cache } = shelf({ maxWeight: 5 })
  for (const pages of [Number.NaN, 0.5, -1, 0])
    expect(() => cache.set('a', sheet('a', pages))).toThrow(RangeError)
  expect(cache.size).toBe(0)
})

test.each([
  [1, 30],
  [4, 9],
  [12, 30]
])(
  'holds what a plain list would over thousands of steps (%d values, weight %d)',
  (maxEntries, maxWeight) => {
    const { cache, gone } = shelf({ maxEntries, maxWeight })
    /** The same, done the slow way: the last one asked for is at the end. */
    let list: [key: string, value: Sheet][] = []
    const goneToo: string[] = []
    const take = (key: string) => {
      const found = list.find(([known]) => known === key)
      list = list.filter((entry) => entry !== found)
      return found?.[1]
    }
    const weight = () => list.reduce((all, [, { pages }]) => all + pages, 0)

    // A small generator of numbers, the same on every run.
    let seed = 7
    const roll = (sides: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % sides
    }
    for (let step = 0; step < 4000; step++) {
      const key = `k${roll(15)}`
      const move = roll(10)
      if (move < 6) {
        const value = sheet(`v${step}`, 1 + roll(8))
        cache.set(key, value)
        const old = take(key)
        if (old) goneToo.push(`${old.name} at ${key}: replace`)
        while (list.length >= maxEntries || weight() + value.pages > maxWeight) {
          const [[oldest, { name }]] = list
          take(oldest)
          goneToo.push(`${name} at ${oldest}: evict`)
        }
        list.push([key, value])
      } else if (move < 8) {
        const value = take(key)
        if (value) list.push([key, value])
        expect(cache.get(key)).toBe(value)
      } else if (move === 8) {
        const value = take(key)
        if (value) goneToo.push(`${value.name} at ${key}: delete`)
        expect(cache.delete(key)).toBe(value !== undefined)
      } else {
        expect(cache.peek(key)).toBe(list.find(([known]) => known === key)?.[1])
      }
      expect([cache.size, cache.weight]).toEqual([list.length, weight()])
    }
    expect(gone).toEqual(goneToo)
  }
)
