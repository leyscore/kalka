import { describe, expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { createResourceResolver } from '#fig/document/resource-reference'

// Layers name styles and variables of libraries by a key, and a version if there are several.
const asset = (localID: number, version?: string) => ({
  guid: guid(localID),
  key: 'brand',
  ...(version && { version })
})
const named = (version?: string) => ({ assetRef: { key: 'brand', ...(version && { version }) } })

describe.each([
  ['before', [asset(1), asset(2, 'v2')]],
  ['after', [asset(2, 'v2'), asset(1)]]
])('with a record without a version %s the others', (_order, records) => {
  const resolve = createResourceResolver(records)

  test('it is the one meant when no version is asked for', () => {
    expect(resolve(named())).toBe('1:1')
  })

  test('it never stands for a version that is not there', () => {
    expect([resolve(named('v2')), resolve(named('v3'))]).toEqual(['1:2', undefined])
  })
})

test('with versions only, one has to be asked for', () => {
  const resolve = createResourceResolver([asset(1, 'v1'), asset(2, 'v2')])
  const asked = ['v1', 'v2', 'v3', undefined].map((version) => resolve(named(version)))
  expect(asked).toEqual(['1:1', '1:2', undefined, undefined])
})

test('a GUID is the id of the record, even if it is not there', () => {
  expect(createResourceResolver([])({ guid: guid(3, 2) })).toBe('2:3')
})
