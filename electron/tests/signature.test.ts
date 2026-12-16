import { describe, expect, test } from 'bun:test'

import { canSelfUpdateSignature } from '../src/handlers/signature'

describe('canSelfUpdateSignature', () => {
  test('refuses the ad-hoc signature of an unsigned build', () => {
    const output = [
      'Executable=/Applications/Kalka.app/Contents/MacOS/Kalka',
      'Identifier=design.kalka.app',
      'CodeDirectory v=20400 size=297 flags=0x2(adhoc) hashes=3+3 location=embedded',
      'Signature=adhoc',
      'TeamIdentifier=not set'
    ].join('\n')
    expect(canSelfUpdateSignature(output)).toBe(false)
  })

  test('refuses a self-signed build, which a Developer ID release cannot satisfy', () => {
    const output = [
      'Identifier=design.kalka.app',
      'CodeDirectory v=20500 size=297 flags=0x10000(runtime) hashes=3+3 location=embedded',
      'Signature size=1650',
      'TeamIdentifier=not set'
    ].join('\n')
    expect(canSelfUpdateSignature(output)).toBe(false)
  })

  test('accepts a build signed with Developer ID', () => {
    const output = [
      'Identifier=design.kalka.app',
      'CodeDirectory v=20500 size=297 flags=0x10000(runtime) hashes=3+3 location=embedded',
      'Signature size=9000',
      'TeamIdentifier=ABCDE12345'
    ].join('\n')
    expect(canSelfUpdateSignature(output)).toBe(true)
  })
})
