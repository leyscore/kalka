import { expect, test } from 'bun:test'

import { parseDiscoveryInfo } from '@kalka/mcp/discovery'

const PUBLISHED = {
  startedAt: '2026-01-01T00:00:00.000Z',
  version: '1.0.0',
  pid: 4242,
  httpPort: 7600,
  socketPath: '/tmp/kalka.sock',
  authRequired: true,
  authToken: 'token'
}

const read = (changes: object = {}) =>
  parseDiscoveryInfo(JSON.stringify({ ...PUBLISHED, ...changes }))

test('a discovery file says which tools are off and what is shared, or means the usual', () => {
  expect(read()).toEqual({ ...PUBLISHED, disabledTools: [], scope: 'document' })
  const restricted = { disabledTools: ['eval'], scope: 'selection' as const }
  expect(read(restricted)).toEqual({ ...PUBLISHED, ...restricted })
})

test('a discovery file is not believed when any of it makes no sense', () => {
  expect(parseDiscoveryInfo('{not json')).toBeNull()
  expect(parseDiscoveryInfo('[]')).toBeNull()
  for (const nonsense of [
    { pid: 0 },
    { httpPort: 70_000 },
    { socketPath: '' },
    { authToken: 42 },
    { disabledTools: [1] }
  ]) {
    expect(read(nonsense)).toBeNull()
  }
})
