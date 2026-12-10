import { describe, expect, test } from 'bun:test'

import { encodeURL } from 'js-base64'

import {
  chatGPTAuthorizationURL,
  chatGPTSessionExpired,
  ChatGPTTokenError,
  CHATGPT_TOKEN_URL,
  exchangeChatGPTCode,
  parseChatGPTCallback,
  parseChatGPTSession,
  readChatGPTIDToken,
  refreshChatGPTSession,
  serializeChatGPTSession,
  type ChatGPTSession
} from '@/app/ai/providers/chatgpt/oauth'

import { fetchStub } from '#tests/helpers/fetch'

const NOW = 1_800_000_000_000
const FLOW = { verifier: 'v', challenge: 'c', state: 's', nonce: 'n' }

function idToken(claims: Record<string, unknown>): string {
  return `header.${encodeURL(JSON.stringify(claims))}.signature`
}

const CLAIMS = {
  iss: 'https://auth.openai.com',
  aud: 'client-1',
  sub: 'user-1',
  email: 'person@example.com',
  nonce: 'n',
  exp: NOW / 1000 + 600
}

const SESSION: ChatGPTSession = {
  clientId: 'client-1',
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  expiresAt: NOW + 3_600_000,
  account: { id: 'user-1', email: 'person@example.com' }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

describe('ChatGPT sign-in', () => {
  test('asks OpenAI to register this installation and to allow spending the plan', () => {
    const url = new URL(
      chatGPTAuthorizationURL({
        redirectURL: 'http://127.0.0.1:4123/callback',
        flow: FLOW,
        hostID: 'urn:uuid:11111111-1111-4111-8111-111111111111',
        appName: 'Kalka'
      })
    )
    expect(url.origin + url.pathname).toBe('https://auth.openai.com/api/accounts/authorize')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'dynamic_agent_client',
      agent_name_hint: 'Kalka',
      ext_agent_host_id: 'urn:uuid:11111111-1111-4111-8111-111111111111',
      response_type: 'code',
      redirect_uri: 'http://127.0.0.1:4123/callback',
      resource: 'https://api.openai.com/v1',
      state: 's',
      nonce: 'n',
      code_challenge: 'c',
      code_challenge_method: 'S256'
    })
    expect(url.searchParams.get('scope')?.split(' ')).toContain('chatgpt.tokens.use.direct')
  })

  test('accepts only the redirect for the current attempt', () => {
    expect(parseChatGPTCallback({ code: 'abc', state: 's', client_id: 'client-1' }, FLOW)).toEqual({
      ok: true,
      code: 'abc',
      clientId: 'client-1'
    })
    expect(parseChatGPTCallback({ code: 'abc', state: 'other', client_id: 'c' }, FLOW)).toEqual({
      ok: false,
      reason: 'failed'
    })
    expect(parseChatGPTCallback({ error: 'access_denied' }, FLOW)).toEqual({
      ok: false,
      reason: 'cancelled'
    })
    expect(parseChatGPTCallback({ error: 'timeout' }, FLOW)).toEqual({
      ok: false,
      reason: 'expired'
    })
  })

  test('falls back to the client id issued before when the redirect leaves it out', () => {
    expect(parseChatGPTCallback({ code: 'abc', state: 's' }, FLOW)).toEqual({
      ok: false,
      reason: 'failed'
    })
    expect(parseChatGPTCallback({ code: 'abc', state: 's' }, FLOW, 'client-1')).toEqual({
      ok: true,
      code: 'abc',
      clientId: 'client-1'
    })
  })

  test('reads the account only from an ID token meant for this attempt', () => {
    const expected = { clientId: 'client-1', nonce: 'n', now: NOW }
    expect(readChatGPTIDToken(idToken(CLAIMS), expected)).toEqual(SESSION.account)
    expect(readChatGPTIDToken(idToken({ ...CLAIMS, nonce: 'other' }), expected)).toBeNull()
    expect(readChatGPTIDToken(idToken({ ...CLAIMS, aud: 'other' }), expected)).toBeNull()
    expect(
      readChatGPTIDToken(idToken({ ...CLAIMS, iss: 'https://evil.test' }), expected)
    ).toBeNull()
    expect(readChatGPTIDToken(idToken({ ...CLAIMS, exp: NOW / 1000 - 1 }), expected)).toBeNull()
    expect(readChatGPTIDToken('not-a-token', expected)).toBeNull()
  })

  test('trades the code for a session without a client secret', async () => {
    let sent = new URLSearchParams()
    const fetchImpl = fetchStub((input, init) => {
      expect(String(input)).toBe(CHATGPT_TOKEN_URL)
      sent = new URLSearchParams(String(init?.body))
      return Promise.resolve(
        json({
          access_token: 'access-1',
          refresh_token: 'refresh-1',
          id_token: idToken(CLAIMS),
          expires_in: 3600
        })
      )
    })
    const session = await exchangeChatGPTCode(
      {
        code: 'abc',
        clientId: 'client-1',
        redirectURL: 'http://127.0.0.1:4123/callback',
        flow: FLOW
      },
      fetchImpl,
      NOW
    )
    expect(session).toEqual(SESSION)
    expect(Object.fromEntries(sent)).toEqual({
      grant_type: 'authorization_code',
      client_id: 'client-1',
      code: 'abc',
      code_verifier: 'v',
      redirect_uri: 'http://127.0.0.1:4123/callback',
      resource: 'https://api.openai.com/v1'
    })
  })

  test('keeps the replaced refresh token when renewing', async () => {
    const fetchImpl = fetchStub(() =>
      Promise.resolve(
        json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 })
      )
    )
    const renewed = await refreshChatGPTSession(SESSION, fetchImpl, NOW + 10)
    expect(renewed).toEqual({
      ...SESSION,
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
      expiresAt: NOW + 10 + 3_600_000
    })
  })

  test('asks for a new sign-in when the refresh token no longer works', async () => {
    const fetchImpl = fetchStub(() => Promise.resolve(json({ error: 'invalid_grant' }, 400)))
    const failure = await refreshChatGPTSession(SESSION, fetchImpl, NOW).catch(
      (error: unknown) => error
    )
    expect(failure).toBeInstanceOf(ChatGPTTokenError)
    expect(failure).toMatchObject({ code: 'invalid_grant', signedOut: true, statusCode: 401 })
  })

  test('treats a session about to expire as expired', () => {
    expect(chatGPTSessionExpired(SESSION, NOW)).toBe(false)
    expect(chatGPTSessionExpired(SESSION, SESSION.expiresAt - 30_000)).toBe(true)
  })

  test('stores a session where a key goes, and tells the two apart', () => {
    expect(parseChatGPTSession(serializeChatGPTSession(SESSION))).toEqual(SESSION)
    expect(parseChatGPTSession('sk-proj-abc')).toBeNull()
    expect(parseChatGPTSession('chatgpt-session:{broken')).toBeNull()
  })
})
