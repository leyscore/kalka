import { expect, test } from 'bun:test'

import type { ACPAgentDef } from '@kalka/core/constants'

import { formatConnectionError } from '@/app/ai/acp/connection'

const agent: ACPAgentDef = {
  id: 'claude-code',
  name: 'Painter',
  command: 'painter-acp',
  args: [],
  installCommand: 'npm i -g painter'
}

const NOT_RUNNING = 'MCP server is not running. Make sure the editor is open.'
const TOO_SLOW = 'MCP server did not respond in time.'

test.each([
  [new Error('connect ECONNREFUSED 127.0.0.1:7600'), NOT_RUNNING],
  [new Error('fetch failed'), NOT_RUNNING],
  [new TypeError('Failed to fetch'), NOT_RUNNING],
  [new Error('Request timeout after 30s'), TOO_SLOW],
  [new Error('connect ETIMEDOUT'), TOO_SLOW],
  [new Error('Something else'), 'Something else'],
  ['only words', 'only words'],
  // Agents reject with JSON-RPC errors, which are plain objects.
  [{ code: -32_000, message: 'Session expired' }, 'Session expired']
])('%p reads "%s"', (error, message) => {
  expect(formatConnectionError(error)).toBe(message)
})

test('an agent that is not installed says how to install it', () => {
  const missing = new Error('spawn painter-acp ENOENT')
  expect(formatConnectionError(missing, agent)).toBe(
    '"painter-acp" is not installed. Install it with: npm i -g painter'
  )
  expect(formatConnectionError(missing, { ...agent, installCommand: undefined })).toBe(
    '"painter-acp" is not installed. Install it and restart Kalka.'
  )
  expect(formatConnectionError(new Error('program not found'))).toBe(
    'ACP agent CLI is not installed.'
  )
})
