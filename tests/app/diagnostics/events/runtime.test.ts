import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'

import { diagnostics, recordRuntimeError } from '@/app/diagnostics'

beforeEach(async () => {
  await diagnostics.clear()
  setSystemTime(new Date('2030-01-01T00:00:00Z'))
})
afterEach(() => {
  setSystemTime()
})

const messages = async () =>
  (await diagnostics.list()).map(({ attributes }) => attributes.message).toSorted()

test('an error nobody caught is written down with where it surfaced', async () => {
  recordRuntimeError(new TypeError('x is null'), 'vue', 'render function')
  const [event] = await diagnostics.list()
  expect(event).toMatchObject({
    name: 'runtime.error',
    category: 'runtime',
    level: 'error',
    attributes: { source: 'vue', info: 'render function', errorName: 'TypeError' }
  })
  expect(event.attributes.stack).toContain('x is null')
})

test('one that comes back at every frame is written down once per spell', async () => {
  const [first, second] = [new Error('first'), new Error('second')]
  const frame = () => {
    recordRuntimeError(first, 'window')
    recordRuntimeError(second, 'window')
  }
  frame()
  frame()
  expect(await messages()).toEqual(['first', 'second'])
  setSystemTime(new Date('2030-01-01T00:00:02Z'))
  frame()
  expect(await messages()).toEqual(['first', 'first', 'second', 'second'])
})
