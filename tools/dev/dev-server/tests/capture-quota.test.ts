import { describe, expect, test } from 'bun:test'

import { takeCapture, type CountStore } from '#vite-config/capture-quota'

function memoryStore(): CountStore & { values: Map<string, string> } {
  const values = new Map<string, string>()
  return {
    values,
    get: async (key) => values.get(key) ?? null,
    put: async (key, value) => {
      values.set(key, value)
    }
  }
}

describe('the daily capture cap', () => {
  test('lets captures through until the day is spent, then again the next day', async () => {
    const store = memoryStore()
    const day = new Date('2026-12-10T10:00:00Z')
    expect(await takeCapture(store, day, 2)).toBe(true)
    expect(await takeCapture(store, day, 2)).toBe(true)
    expect(await takeCapture(store, day, 2)).toBe(false)
    expect(await takeCapture(store, new Date('2026-12-11T00:00:01Z'), 2)).toBe(true)
  })
})
