import { beforeEach, expect, test } from 'bun:test'

import {
  clearRemoteActivity,
  recordRemoteRequest,
  remoteActivity,
  REMOTE_ACTIVITY_LIMIT,
  remoteLastRequest
} from '@/app/automation/remote/activity'
import {
  createRequestAssembler,
  parseRelayMessage,
  type RelayRequest,
  type RelayResponse
} from '@/app/automation/remote/protocol'

const AGENT = { id: 'g1', name: 'Claude' }

function toolCall(name: string): RelayRequest {
  return {
    id: 'r1',
    method: 'POST',
    path: '/mcp',
    headers: {},
    agent: AGENT,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name } })
  }
}

function answer(body: unknown, status = 200): RelayResponse {
  return { status, headers: {}, body: JSON.stringify(body), base64: false }
}

beforeEach(clearRemoteActivity)

test('the relay keeps the agent the server names on a request', () => {
  const message = parseRelayMessage(
    JSON.stringify({
      type: 'request',
      id: 'a',
      method: 'POST',
      path: '/mcp',
      headers: {},
      body: '{}',
      agent: AGENT
    })
  )
  expect(message).not.toBeNull()
  const request = message ? createRequestAssembler().take(message) : null
  expect(request?.agent).toEqual(AGENT)
})

test('each tool call is logged with its agent, newest first, and failures are marked', () => {
  recordRemoteRequest(toolCall('create_shape'), answer({ result: { content: [] } }), 1000)
  recordRemoteRequest(
    toolCall('set_fill'),
    answer({ result: { content: [], isError: true } }),
    2000
  )
  recordRemoteRequest(toolCall('render'), null, 3000)
  expect(remoteActivity.value.map((entry) => [entry.tool, entry.agent, entry.failed])).toEqual([
    ['render', 'Claude', true],
    ['set_fill', 'Claude', true],
    ['create_shape', 'Claude', false]
  ])
})

test('other requests say an agent is at work without filling the log', () => {
  const listTools: RelayRequest = {
    ...toolCall('x'),
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  }
  recordRemoteRequest(listTools, answer({ result: { tools: [] } }), 5000)
  expect(remoteActivity.value).toHaveLength(0)
  expect(remoteLastRequest.value).toEqual({ at: 5000, agent: 'Claude' })
})

test('a request without a named agent and file downloads are handled', () => {
  recordRemoteRequest({ ...toolCall('export'), agent: undefined }, answer({ result: {} }), 1)
  expect(remoteActivity.value[0]?.agent).toBeNull()
  recordRemoteRequest(
    {
      id: 'f',
      method: 'GET',
      path: '/assets/0123456789abcdef0123456789abcdef.png',
      headers: {},
      body: ''
    },
    { status: 200, headers: {}, body: 'AAAA', base64: true },
    2
  )
  expect(remoteActivity.value).toHaveLength(1)
  expect(remoteLastRequest.value?.at).toBe(1)
})

test('the log keeps only the latest entries', () => {
  for (let index = 0; index < REMOTE_ACTIVITY_LIMIT + 5; index++)
    recordRemoteRequest(toolCall(`tool_${index}`), answer({ result: {} }), index)
  expect(remoteActivity.value).toHaveLength(REMOTE_ACTIVITY_LIMIT)
  expect(remoteActivity.value[0]?.tool).toBe(`tool_${REMOTE_ACTIVITY_LIMIT + 4}`)
})
