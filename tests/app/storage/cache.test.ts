import { afterEach, beforeEach, expect, test } from 'bun:test'

import * as v from 'valibot'

import {
  readCacheJSON,
  readCacheText,
  removeCachePrefix,
  writeCacheJSON,
  writeCacheText
} from '@/app/cache'

import { entriesOf, textStorage } from '#tests/helpers/storage'

const Price = v.object({ price: v.number() })

let storage: Storage
beforeEach(() => {
  storage = textStorage()
  Object.assign(globalThis, { window: { localStorage: storage } })
})
afterEach(() => void Reflect.deleteProperty(globalThis, 'window'))

test('a browser keeps texts under names that say they are cached', async () => {
  await writeCacheText('prices/all', 'Free')
  expect(entriesOf(storage)).toEqual({ 'kalka:cache:v1:prices/all': 'Free' })
  expect(await readCacheText('prices/all')).toBe('Free')
  expect(await readCacheText('prices')).toBeNull()
})

test('a value is read until it is too old', async () => {
  await writeCacheJSON('price', { price: 12 })
  expect(await readCacheJSON('price', Price)).toEqual({ price: 12 })
  expect(await readCacheJSON('price', Price, 60_000)).toEqual({ price: 12 })
  expect(await readCacheJSON('price', Price, -1)).toBeNull()
})

test.each([
  ['not JSON', '{price'],
  ['a value without its date', '{"value":{"price":12}}'],
  ['of another shape', `{"updatedAt":${Date.now()},"value":{"price":"12"}}`]
])('what is kept is as good as nothing if it is %s', async (_, kept) => {
  await writeCacheText('price', kept)
  expect(await readCacheJSON('price', Price)).toBeNull()
})

test('what is cached for one thing is cleared without the rest', async () => {
  for (const key of ['prices/a', 'prices/b', 'fonts/a']) await writeCacheText(key, key)
  storage.setItem('prices/mine', 'Not cached')
  await removeCachePrefix('prices')
  expect(Object.values(entriesOf(storage)).toSorted()).toEqual(['Not cached', 'fonts/a'])
})
