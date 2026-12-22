import { afterEach, expect, test } from 'bun:test'

import {
  getActiveProvider,
  setActiveStockPhotoProvider,
  setPexelsAPIKey,
  setUnsplashAccessKey
} from '#core/tools/stock-photo/providers'

import { expectDefined } from '#tests/helpers/assert'

const before = getActiveProvider()?.name ?? null

afterEach(() => {
  setPexelsAPIKey(null)
  setUnsplashAccessKey(null)
  setActiveStockPhotoProvider(before)
})

test.each([
  ['pexels', setPexelsAPIKey],
  ['unsplash', setUnsplashAccessKey]
] as const)('%s asks for its key when it searches, and not before', async (name, setKey) => {
  let asked = 0
  setKey(async () => {
    asked += 1
    return null
  })
  setActiveStockPhotoProvider(name)
  const provider = expectDefined(getActiveProvider(), `provider ${name}`)
  expect(asked).toBe(0)

  const search = provider.search('forest', { perPage: 1, orientation: 'square', targetDim: 100 })
  expect(await search.catch(String)).toContain('not configured')
  expect(asked).toBe(1)
})
