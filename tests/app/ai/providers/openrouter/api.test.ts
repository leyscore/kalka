import { describe, expect, test } from 'bun:test'

import {
  issueOpenRouterKey,
  openRouterAccount,
  openRouterCode,
  openRouterPermissionURL
} from '@/app/ai/providers/openrouter/api'
import { pkceChallenge } from '@/app/runtime/pkce'

import { fetchStub } from '#tests/helpers/fetch'

const FLOW = { verifier: 'the-verifier', challenge: 'the-challenge', state: 'attempt-2' }

/** An OpenRouter that always gives the same answer, and keeps what it was asked. */
function openRouter(answer: unknown, status = 200) {
  const asked: Request[] = []
  const request = fetchStub(async (input, init) => {
    asked.push(new Request(input, init))
    return Response.json(answer, { status })
  })
  return { asked, request }
}

test('a PKCE challenge is the one RFC 7636 gives for its example', async () => {
  const challenge = await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')
  expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
})

describe('asking for a key', () => {
  test('sends the person to OpenRouter with what identifies the attempt', () => {
    const page = new URL(openRouterPermissionURL('http://localhost:4123/back?a=1', FLOW, 'Kalka'))
    expect(page.href).toStartWith('https://openrouter.ai/auth?')
    expect([...page.searchParams].sort()).toEqual([
      ['callback_url', 'http://localhost:4123/back?a=1'],
      ['code_challenge', 'the-challenge'],
      ['code_challenge_method', 'S256'],
      ['key_label', 'Kalka'],
      ['state', 'attempt-2']
    ])
  })

  test('takes the code of this attempt only, and none when the person said no', () => {
    expect(openRouterCode('?state=attempt-2&code=abc', FLOW)).toBe('abc')
    expect(openRouterCode('?state=attempt-2', FLOW)).toBeNull()
    expect(() => openRouterCode('?state=attempt-1&code=abc', FLOW)).toThrow('another sign-in')
  })

  test('trades the code and its verifier for the key', async () => {
    const { asked, request } = openRouter({ key: 'sk-or-v1-test' })
    expect(await issueOpenRouterKey('abc', FLOW, request)).toBe('sk-or-v1-test')
    expect(asked.map(({ method, url }) => `${method} ${url}`)).toEqual([
      'POST https://openrouter.ai/api/v1/auth/keys'
    ])
    expect(await asked[0]?.json()).toEqual({
      code: 'abc',
      code_verifier: 'the-verifier',
      code_challenge_method: 'S256'
    })
  })

  test('fails when the code is refused, or the answer holds no key', async () => {
    const refusing = openRouter({ error: { message: 'Invalid code' } }, 400)
    await expect(issueOpenRouterKey('abc', FLOW, refusing.request)).rejects.toThrow('400')
    for (const answer of [{}, { key: '' }]) {
      await expect(issueOpenRouterKey('abc', FLOW, openRouter(answer).request)).rejects.toThrow()
    }
  })
})

describe('checking a key', () => {
  test('tells whose it is, asking with the key itself', async () => {
    const { asked, request } = openRouter({
      data: { label: 'Kalka', is_free_tier: true, usage: 0 }
    })
    expect(await openRouterAccount('sk-or-v1-test', request)).toEqual({
      label: 'Kalka',
      freeTier: true
    })
    expect(asked[0]?.url).toBe('https://openrouter.ai/api/v1/key')
    expect(asked[0]?.headers.get('authorization')).toBe('Bearer sk-or-v1-test')
  })

  test('takes a key OpenRouter says nothing of, and refuses one it does not take', async () => {
    const silent = openRouter({ data: { usage: 0 } })
    expect(await openRouterAccount('sk', silent.request)).toEqual({ label: '', freeTier: false })
    const refusing = openRouter({ error: { code: 401, message: 'Invalid credentials' } }, 401)
    await expect(openRouterAccount('sk-or-bad', refusing.request)).rejects.toThrow('401')
  })
})
