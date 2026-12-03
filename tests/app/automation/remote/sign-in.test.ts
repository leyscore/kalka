import { describe, expect, test } from 'bun:test'

import { isSignIn } from '@/app/automation/remote/sign-in'

const cloud = { url: 'https://app.kalka.design', userId: 'a1' }

describe('isSignIn', () => {
  test('an account where there was none is a sign-in', () => {
    expect(isSignIn(null, cloud)).toBe(true)
  })

  test('another person or another server is a sign-in', () => {
    expect(isSignIn(cloud, { ...cloud, userId: 'b2' })).toBe(true)
    expect(isSignIn(cloud, { ...cloud, url: 'https://kalka.example.com' })).toBe(true)
  })

  test('the same account read again is not a sign-in', () => {
    expect(isSignIn(cloud, { ...cloud })).toBe(false)
  })

  test('signing out is not a sign-in', () => {
    expect(isSignIn(cloud, null)).toBe(false)
    expect(isSignIn(null, null)).toBe(false)
  })
})
