import { expect, test } from 'bun:test'

import { parsePhotoRequests } from '#core/tools/stock-photo/requests'

const FOREST = { id: '1:2', query: 'forest' }
const INVALID = { error: 'Invalid JSON in requests' }

test('photo requests are one or a list', () => {
  for (const given of [FOREST, [FOREST]]) {
    expect(parsePhotoRequests(JSON.stringify(given))).toEqual([FOREST])
  }
})

test('photo requests that are cut short are refused', () => {
  expect(parsePhotoRequests('[{"id":')).toEqual(INVALID)
})

test('photo requests cannot reach the prototype of objects', () => {
  const hostile = '[{"id":"1:2","query":"forest","__proto__":{"polluted":true}}]'
  expect(parsePhotoRequests(hostile)).toEqual(INVALID)
  expect({}).not.toHaveProperty('polluted')
})
