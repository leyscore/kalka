import { afterEach, expect, spyOn, test } from 'bun:test'

import { getAutomationHealthFailure, readAutomationHealth } from '@/app/automation/mcp/spawn'

import { fetchStub } from '#tests/helpers/fetch'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

/** What the app makes of the answer of its MCP server. */
async function probe(answer: () => Response) {
  spyOn(globalThis, 'fetch').mockImplementation(fetchStub(async () => answer()))
  return { health: await readAutomationHealth('token'), failure: getAutomationHealthFailure() }
}

test('a server that answers well is healthy, whatever went wrong before', async () => {
  await probe(() => new Response('', { status: 500 }))
  expect(await probe(() => Response.json({ status: 'ok', version: '1.2.3' }))).toEqual({
    health: { status: 'ok', version: '1.2.3' },
    failure: null
  })
})

test.each([
  ['refuses the token', () => new Response('', { status: 401 }), 'rejected', 'HTTP 401'],
  ['forbids the token', () => new Response('', { status: 403 }), 'rejected', 'HTTP 403'],
  ['is broken', () => new Response('', { status: 500 }), 'malformed', 'HTTP 500'],
  ['is another program', () => Response.json({ hello: 1 }), 'malformed', 'HTTP 200']
] as const)('a server that %s is not', async (_what, answer, code, detail) => {
  expect(await probe(answer)).toEqual({ health: null, failure: { code, detail } })
})

test('a server that is not there is unreachable, at the address tried', async () => {
  const { health, failure } = await probe(() => {
    throw new Error('Connection refused')
  })
  expect(health).toBeNull()
  expect(failure).toEqual({ code: 'unreachable', detail: expect.stringMatching(/^http:/) })
})
