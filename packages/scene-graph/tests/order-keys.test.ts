import { describe, expect, test } from 'bun:test'

import {
  fractionalPosition,
  hasOrderKeyBetween,
  orderKeyBetween,
  siblingOrderKeys
} from '@kalka/scene-graph/order-keys'

type Bounds = readonly [low: string | null, high: string | null]

/** Fails unless these keys, without the open ends, each come after the one before. */
function expectInOrder(...keys: (string | null)[]) {
  const given = keys.filter((key) => key !== null)
  expect(given.slice(1).filter((key, index) => key <= given[index])).toEqual([])
}

/** The key made between two, after checking that it is. */
function between([low, high]: Bounds, suffix?: string) {
  const key = orderKeyBetween(low, high, suffix)
  expectInOrder(low, key, high)
  return key
}

test('siblings are numbered with printable keys, in their order', () => {
  expect([0, 93, 94, 188].map(fractionalPosition)).toEqual(['!', '~', '~!', '~~!'])
})

describe('a key between two others', () => {
  const open: Bounds[] = [
    [null, null],
    [null, '#'],
    [null, '"'],
    ['~', null],
    ['!', '"'],
    ['a', 'b'],
    ['a', 'a!!!'],
    // Figma's own keys can have spaces, which come before all printable characters.
    ['&RQTOt7CO', '&RQTOt7CO O']
  ]
  test.each(open)('fits between %p and %p, with and without a suffix', (low, high) => {
    expect(hasOrderKeyBetween(low, high)).toBe(true)
    between([low, high])
    between([low, high], 'xyz')
  })

  test('ends with its suffix, unless only a bare key fits', () => {
    expect(between(['!', '#'], 'xyz')).toBe('"xyz')
    expect(between(['a', 'a!!'], 'xyz')).toBe('a!')
  })

  test('is the start of the higher one if nothing else is lower', () => {
    expect(between(['a', 'a!!'])).toBe('a!')
    expect(between([null, '!!'])).toBe('!')
  })

  const full: Bounds[] = [
    [null, '!'],
    ['a', 'a!'],
    ['b', 'a'],
    ['a', 'a']
  ]
  test.each(full)(
    'only comes after the lower one when none fits, as with %p and %p',
    (low, high) => {
      expect(hasOrderKeyBetween(low, high)).toBe(false)
      expect(orderKeyBetween(low, high)).toBe(between([low, null]))
    }
  )

  test('leaves room for one between two made in the same place by different people', () => {
    const [first, second] = [between(['!', '#'], 'AAA'), between(['!', '#'], 'zzz')]
    expectInOrder(first, between([first, second], 'mmm'), second)
  })

  test('stays short, whether many are added at the end or into one gap', () => {
    let last = '$'
    for (let count = 0; count < 500; count++) last = between([last, null])
    expect(last.length).toBeLessThan(100)

    // A character halves the gap about six times, so keys get longer every few of them.
    const people = ['Kq7', '#a~', 'P0P', '!!z', '~~~']
    let high = '#'
    for (let count = 0; count < 1000; count++)
      high = between(['!', high], people[count % people.length])
    expect(high.length).toBeLessThan(250)
  })
})

describe('the keys of siblings', () => {
  test('are their places when none was imported', () => {
    expect(siblingOrderKeys([undefined, undefined, undefined])).toEqual(['!', '"', '#'])
  })

  /** Imported keys, and those that have to stay. A `·` stands for one that is made. */
  const cases: [title: string, imported: (string | null | undefined)[], kept: string[]][] = [
    ['those in order', ['!', '#', '%', undefined], ['!', '#', '%', '·']],
    ['all, before which a layer is added', [undefined, '!', '"', '#'], ['·', '·', '·', '·']],
    ['those around an added layer', ['!', undefined, '"'], ['!', '·', '"']],
    ['the others when one was moved first', ['$', '!O', '"', '#'], ['·', '!O', '"', '#']],
    ['those that a moved layer passed', [null, '~', '!O', '"', '#'], ['·', '·', '!O', '"', '#']],
    ['the first over a lower one after it', ['"', '!', '#'], ['"', '·', '#']],
    ['what it can when no key fits', ['a', undefined, 'a!'], ['·', '·', '·']],
    [
      'those with spaces',
      ['&RQTOt7CO', null, '&RQTOt7CO O', '&RQTOt7CO f', null],
      ['&RQTOt7CO', '·', '&RQTOt7CO O', '&RQTOt7CO f', '·']
    ]
  ]
  test.each(cases)('keep %s', (_, imported, kept) => {
    const keys = siblingOrderKeys(imported)
    expect(keys.map((key, index) => (kept[index] === '·' ? '·' : key))).toEqual(kept)
    expect(keys).toHaveLength(imported.length)
    expectInOrder(...keys)
  })

  test('end with a suffix if they are made and one is asked for', () => {
    const keys = siblingOrderKeys(['!', undefined, undefined, '%'], { suffix: () => 'Q' })
    expect(keys.map((key) => key.endsWith('Q'))).toEqual([false, true, true, false])
    expectInOrder(...keys)
  })
})
