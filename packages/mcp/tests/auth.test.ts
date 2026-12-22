import { expect, test } from 'bun:test'

import { bearerToken, isAuthorized, mcpRequestToken } from '../src/auth'

test('a server lets in who shows its token, or anyone when it has none', () => {
  const allowed = ([shown, expected]: Array<string | null>) =>
    isAuthorized(shown ?? null, expected ?? null)
  expect(
    [
      ['secret', 'secret'],
      [null, null],
      ['unneeded', null]
    ].every(allowed)
  ).toBe(true)
  expect(
    [
      ['secret-x', 'secret'],
      [null, 'secret']
    ].some(allowed)
  ).toBe(false)
})

test('a request shows its token as a bearer, or in the header of IDE plugins', () => {
  expect(bearerToken('Bearer secret')).toBe('secret')
  expect(bearerToken('Basic secret')).toBeNull()
  expect(mcpRequestToken(undefined, 'from-header')).toBe('from-header')
  expect(mcpRequestToken('Bearer secret', 'from-header')).toBe('secret')
})
