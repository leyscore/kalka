// Remote agents: an MCP client registers, a member allows it (OAuth with PKCE), and its MCP
// requests reach the member's Kalka through the relay, here a stand-in app on a WebSocket.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'

import WebSocket from 'ws'

import { admin, BASE, call, member } from './lib.mjs'

const b64url = (bytes) => Buffer.from(bytes).toString('base64url')
const verifier = b64url(randomBytes(32))
const challenge = b64url(createHash('sha256').update(verifier).digest())
const REDIRECT = 'http://127.0.0.1:33418/callback'

async function form(path, fields) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields)
  })
  return { status: res.status, body: await res.json() }
}

async function mcp(token, body, headers = {}) {
  const res = await fetch(BASE + '/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers
    },
    body: JSON.stringify(body)
  })
  return { status: res.status, headers: res.headers, text: await res.text() }
}

const { token: adminToken } = await admin()
const designer = await member(adminToken, 'editor', 'designer')

// Discovery: an unauthenticated request says where to sign in.
const anonymous = await mcp(null, { jsonrpc: '2.0', id: 1, method: 'initialize' })
assert.equal(anonymous.status, 401)
const challengeHeader = anonymous.headers.get('www-authenticate') ?? ''
assert.match(challengeHeader, /resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource"/)
const resource = await (await fetch(BASE + '/.well-known/oauth-protected-resource/mcp')).json()
assert.ok(resource.resource.endsWith('/mcp'))
const meta = await (await fetch(BASE + '/.well-known/oauth-authorization-server')).json()
assert.deepEqual(meta.code_challenge_methods_supported, ['S256'])
assert.equal(
  meta.authorization_response_iss_parameter_supported,
  true,
  'the code comes back with iss (RFC 9207)'
)

// Registration refuses addresses that could run code, and takes loopback and https ones.
const bad = await fetch(BASE + meta.registration_endpoint.replace(/^https?:\/\/[^/]+/, ''), {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ client_name: 'Bad', redirect_uris: ['javascript:alert(1)'] })
})
assert.equal(bad.status, 400)
const registered = await fetch(BASE + '/oauth/register', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ client_name: 'Test agent', redirect_uris: [REDIRECT] })
})
assert.equal(registered.status, 201)
const client = await registered.json()

// The consent page opens only for the client's own redirect address.
const page = await fetch(
  `${BASE}/oauth/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=${encodeURIComponent(REDIRECT)}&code_challenge=${challenge}&code_challenge_method=S256&state=xyz`
)
assert.equal(page.status, 200)
assert.match(await page.text(), /Test agent/)
// A client on the member's computer may listen on another loopback port each time (RFC 8252).
const otherPort = await fetch(
  `${BASE}/oauth/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=${encodeURIComponent('http://127.0.0.1:40001/callback')}&code_challenge=${challenge}&code_challenge_method=S256`
)
assert.match(await otherPort.text(), /Test agent/)
const otherPath = await fetch(
  `${BASE}/oauth/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=${encodeURIComponent('http://127.0.0.1:33418/elsewhere')}&code_challenge=${challenge}&code_challenge_method=S256`
)
assert.match(await otherPath.text(), /not valid/, 'but not on another path')
const elsewhere = await fetch(
  `${BASE}/oauth/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=${encodeURIComponent('https://evil.example/cb')}&code_challenge=${challenge}&code_challenge_method=S256`
)
assert.match(await elsewhere.text(), /not valid/)
await assert.rejects(
  call(
    'POST',
    '/api/agents/authorize',
    {
      clientId: client.client_id,
      redirectUri: 'https://evil.example/cb',
      codeChallenge: challenge
    },
    designer.token
  ),
  /400/
)

// The member allows it; the code works once, with the right verifier only.
const { redirect } = await call(
  'POST',
  '/api/agents/authorize',
  { clientId: client.client_id, redirectUri: REDIRECT, codeChallenge: challenge, state: 'xyz' },
  designer.token
)
const back = new URL(redirect)
assert.equal(back.origin + back.pathname, REDIRECT)
assert.equal(back.searchParams.get('state'), 'xyz')
const code = back.searchParams.get('code')
const wrong = await form('/oauth/token', {
  grant_type: 'authorization_code',
  code,
  client_id: client.client_id,
  redirect_uri: REDIRECT,
  code_verifier: b64url(randomBytes(32))
})
assert.equal(wrong.body.error, 'invalid_grant')
const { redirect: again } = await call(
  'POST',
  '/api/agents/authorize',
  { clientId: client.client_id, redirectUri: REDIRECT, codeChallenge: challenge },
  designer.token
)
const exchanged = await form('/oauth/token', {
  grant_type: 'authorization_code',
  code: new URL(again).searchParams.get('code'),
  client_id: client.client_id,
  redirect_uri: REDIRECT,
  code_verifier: verifier
})
assert.equal(exchanged.status, 200, JSON.stringify(exchanged.body))
const tokens = exchanged.body
assert.equal(tokens.token_type, 'Bearer')
const reused = await form('/oauth/token', {
  grant_type: 'authorization_code',
  code: new URL(again).searchParams.get('code'),
  client_id: client.client_id,
  redirect_uri: REDIRECT,
  code_verifier: verifier
})
assert.equal(reused.body.error, 'invalid_grant', 'a code works once')

// Kalka is not connected yet: the server still answers discovery, so an agent or a directory
// sees every tool, and a tool call says what to do.
const hello = await mcp(tokens.access_token, {
  jsonrpc: '2.0',
  id: 6,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'scanner', version: '1' }
  }
})
assert.equal(hello.status, 200)
const helloBody = JSON.parse(hello.text)
assert.deepEqual(
  [helloBody.id, helloBody.result.protocolVersion, helloBody.result.serverInfo.name],
  [6, '2025-06-18', 'kalka']
)
assert.ok(
  helloBody.result.instructions && helloBody.result.capabilities.tools,
  'instructions and capabilities come with it'
)
assert.ok(hello.headers.get('mcp-session-id'), 'a session the app answers 404 for once it connects')
assert.equal(
  (await mcp(tokens.access_token, { jsonrpc: '2.0', method: 'notifications/initialized' })).status,
  202
)
const offline = await mcp(tokens.access_token, { jsonrpc: '2.0', id: 7, method: 'tools/list' })
assert.equal(offline.status, 200)
const offlineTools = JSON.parse(offline.text).result.tools
const selection = offlineTools.find((tool) => tool.name === 'get_selection')
assert.ok(
  offlineTools.length > 50 && selection?.annotations?.readOnlyHint === true,
  'the tools with their annotations'
)
const offlineCall = JSON.parse(
  (
    await mcp(tokens.access_token, {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: { name: 'get_selection', arguments: {} }
    })
  ).text
)
assert.equal(offlineCall.result.isError, true)
assert.match(offlineCall.result.content[0].text, /Remote agents/)

// The app connects with a one-use ticket and answers; long bodies travel in parts.
const { ticket } = await call('POST', '/api/agents/relay-ticket', {}, designer.token)
const app = new WebSocket(`${BASE.replace(/^http/, 'ws')}/agents/relay?ticket=${ticket}`)
await new Promise((resolve, reject) => {
  app.once('open', resolve)
  app.once('error', reject)
})
const seen = []
// The app is connected but its own MCP server is down.
let broken = false
const LONG = 'x'.repeat(600 * 1024)
const incoming = new Map()
app.on('message', (raw) => {
  const message = JSON.parse(String(raw))
  if (message.type === 'part') {
    const entry = incoming.get(message.id)
    entry.parts[message.index] = message.data
    if (entry.parts.filter((part) => part !== undefined).length === entry.message.parts)
      answer(entry.message, entry.parts.join(''))
    return
  }
  if (message.type !== 'request') return
  seen.push(message)
  if (message.parts) incoming.set(message.id, { message, parts: new Array(message.parts) })
  else answer(message, message.body)
})
function answer(message, body) {
  const request = JSON.parse(body || '{}')
  if (message.path.startsWith('/assets/')) {
    app.send(
      JSON.stringify({
        type: 'response',
        id: message.id,
        status: 200,
        headers: { 'content-type': 'image/png' },
        base64: true,
        body: Buffer.from('PNG!').toString('base64')
      })
    )
    return
  }
  if (broken) {
    app.send(
      JSON.stringify({
        type: 'response',
        id: message.id,
        status: 502,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ error: 'Restart the MCP server.' })
      })
    )
    return
  }
  const text = JSON.stringify({
    jsonrpc: '2.0',
    id: request.id,
    result: { echo: request.method, long: request.method === 'big' ? LONG : '' }
  })
  const head = {
    type: 'response',
    id: message.id,
    status: 200,
    headers: { 'content-type': 'application/json', 'mcp-session-id': 'session-1' }
  }
  if (text.length < 200 * 1024) {
    app.send(JSON.stringify({ ...head, body: text }))
    return
  }
  const parts = []
  for (let i = 0; i < text.length; i += 256 * 1024) parts.push(text.slice(i, i + 256 * 1024))
  app.send(JSON.stringify({ ...head, parts: parts.length }))
  parts.forEach((data, index) =>
    app.send(JSON.stringify({ type: 'part', id: message.id, index, data }))
  )
}
const refused = await new Promise((resolve) => {
  const second = new WebSocket(`${BASE.replace(/^http/, 'ws')}/agents/relay?ticket=${ticket}`)
  second.once('unexpected-response', (_request, response) => resolve(response.statusCode))
  second.once('open', () => {
    second.close()
    resolve(101)
  })
})
assert.equal(refused, 401, 'a ticket works once')

const answered = await mcp(
  tokens.access_token,
  { jsonrpc: '2.0', id: 8, method: 'tools/list' },
  { 'Mcp-Protocol-Version': '2025-06-18' }
)
assert.equal(answered.status, 200, answered.text)
assert.equal(JSON.parse(answered.text).result.echo, 'tools/list')
assert.equal(answered.headers.get('mcp-session-id'), 'session-1')
assert.equal(seen.at(-1).headers['mcp-protocol-version'], '2025-06-18')
assert.equal(
  seen.at(-1).headers.authorization,
  undefined,
  'the agent’s token never reaches the app'
)
assert.equal(seen.at(-1).agent?.name, 'Test agent', 'the app learns which allowed agent is working')
const big = await mcp(tokens.access_token, {
  jsonrpc: '2.0',
  id: 9,
  method: 'big',
  params: { pad: 'y'.repeat(300 * 1024) }
})
assert.equal(JSON.parse(big.text).result.long.length, LONG.length, 'long answers come back whole')
assert.equal(JSON.parse(seen.at(-1).body ?? 'null'), null, 'a long request travels in parts')

// An app that cannot reach its MCP server: discovery still works, a tool call says what is wrong.
broken = true
const listedAnyway = await mcp(tokens.access_token, {
  jsonrpc: '2.0',
  id: 11,
  method: 'tools/list'
})
assert.equal(listedAnyway.status, 200)
assert.equal(JSON.parse(listedAnyway.text).result.tools.length, offlineTools.length)
const brokenCall = JSON.parse(
  (
    await mcp(tokens.access_token, {
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'get_selection', arguments: {} }
    })
  ).text
)
assert.deepEqual(brokenCall.result, {
  content: [{ type: 'text', text: 'Restart the MCP server.' }],
  isError: true
})
broken = false

// Files a tool returned are served through the relay.
const file = await fetch(`${BASE}/agents/assets/${designer.user.id}/${'a'.repeat(32)}.png`)
assert.equal(file.status, 200)
assert.equal(Buffer.from(await file.arrayBuffer()).toString(), 'PNG!')

// The member sees the agent; a refresh token rotates.
const listed = await call('GET', '/api/me/agents', null, designer.token)
assert.equal(listed.connected, true)
assert.equal(listed.grants.length, 1)
assert.equal(listed.grants[0].clientName, 'Test agent')
const refreshed = await form('/oauth/token', {
  grant_type: 'refresh_token',
  refresh_token: tokens.refresh_token,
  client_id: client.client_id
})
assert.equal(refreshed.status, 200)
const stale = await form('/oauth/token', {
  grant_type: 'refresh_token',
  refresh_token: tokens.refresh_token,
  client_id: client.client_id
})
assert.equal(stale.body.error, 'invalid_grant', 'the old refresh token stops working')
assert.equal(
  (await mcp(tokens.access_token, { jsonrpc: '2.0', id: 10, method: 'ping' })).status,
  401,
  'the old access token too'
)

// Tool calls are counted for the member, week by week; nothing else an agent sends is.
const agentToken = refreshed.body.access_token
const toolCall = (id) =>
  mcp(agentToken, { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'get_selection' } })
const usage = async () => (await call('GET', '/api/me/agents', null, designer.token)).usage
assert.deepEqual(
  [(await usage()).calls, (await usage()).limit, (await usage()).remaining],
  [0, null, null],
  'no limit unless the server sets one'
)
assert.equal((await toolCall(20)).status, 200)
assert.equal((await usage()).calls, 1)

// A weekly limit, off by default: at the limit the agent reads why, and the call never reaches Kalka.
await assert.rejects(
  call('PUT', '/api/settings', { values: { KALKA_MCP_WEEKLY_CALLS: '3' } }, designer.token),
  /403/
)
await call('PUT', '/api/settings', { values: { KALKA_MCP_WEEKLY_CALLS: '3' } }, adminToken)
assert.deepEqual([(await usage()).limit, (await usage()).remaining], [3, 2])
assert.equal(JSON.parse((await toolCall(21)).text).result.echo, 'tools/call')
assert.equal(JSON.parse((await toolCall(22)).text).result.echo, 'tools/call')
const reached = seen.length
const refusedCall = await toolCall(23)
assert.equal(refusedCall.status, 200, 'a JSON-RPC error the client can read')
const limitError = JSON.parse(refusedCall.text)
assert.equal(limitError.id, 23)
assert.match(
  limitError.error.message,
  /^Weekly remote MCP limit reached: 3 tool calls a week\. It resets on \d{4}-\d{2}-\d{2} /
)
assert.match(limitError.error.message, /local MCP server/)
assert.equal(limitError.error.data.reason, 'weekly_limit')
assert.deepEqual(
  [limitError.error.data.calls, limitError.error.data.limit, limitError.error.data.remaining],
  [3, 3, 0]
)
assert.ok(
  limitError.error.data.resetsAt > Date.now() &&
    new Date(limitError.error.data.resetsAt).getUTCDay() === 1,
  'the week ends on a Monday'
)
assert.equal(seen.length, reached, 'a refused call never reaches Kalka')
assert.equal((await usage()).calls, 3, 'and is not counted')
const batch = await mcp(agentToken, [
  { jsonrpc: '2.0', id: 24, method: 'tools/call' },
  { jsonrpc: '2.0', id: 25, method: 'tools/call' }
])
assert.deepEqual(
  JSON.parse(batch.text).map((item) => [item.id, item.error.data.reason]),
  [
    [24, 'weekly_limit'],
    [25, 'weekly_limit']
  ]
)
assert.equal(
  JSON.parse((await mcp(agentToken, { jsonrpc: '2.0', id: 26, method: 'tools/list' })).text).result
    .echo,
  'tools/list',
  'the rest of MCP still works at the limit'
)

// An administrator reads who used what; the limit lifts when it is cleared.
await assert.rejects(call('GET', '/api/agents/usage', null, designer.token), /403/)
const report = await call('GET', '/api/agents/usage', null, adminToken)
assert.equal(report.limits.weeklyCalls, 3)
assert.deepEqual(
  report.members
    .filter((item) => item.userId === designer.user.id)
    .map((item) => [item.email, item.calls, item.remaining]),
  [[designer.email, 3, 0]]
)
// The limit can be one pool for the whole server: the designer's calls then count for everyone.
await call('PUT', '/api/settings', { values: { KALKA_MCP_WEEKLY_SCOPE: 'server' } }, adminToken)
const adminUsage = (await call('GET', '/api/me/agents', null, adminToken)).usage
assert.deepEqual(
  [adminUsage.calls, adminUsage.total, adminUsage.shared, adminUsage.remaining],
  [0, 3, true, 0]
)
assert.match(JSON.parse((await toolCall(28)).text).error.message, /shared by the whole team/)
await call(
  'PUT',
  '/api/settings',
  { values: { KALKA_MCP_WEEKLY_CALLS: '', KALKA_MCP_WEEKLY_SCOPE: '' } },
  adminToken
)
assert.equal(JSON.parse((await toolCall(27)).text).result.echo, 'tools/call')
assert.deepEqual([(await usage()).calls, (await usage()).limit], [4, null])

// Requests each minute are limited too, generously unless the server says otherwise.
await call('PUT', '/api/settings', { values: { KALKA_MCP_RATE_PER_MINUTE: '2' } }, adminToken)
const hurried = []
for (const id of [30, 31, 32])
  hurried.push(await mcp(agentToken, { jsonrpc: '2.0', id, method: 'ping' }))
const slowed = hurried.at(-1)
assert.equal(slowed.status, 429)
assert.equal(slowed.headers.get('retry-after'), '60')
assert.equal(JSON.parse(slowed.text).error.data.reason, 'rate_limit')
await call('PUT', '/api/settings', { values: { KALKA_MCP_RATE_PER_MINUTE: '' } }, adminToken)
assert.equal(
  (await mcp(agentToken, { jsonrpc: '2.0', id: 33, method: 'ping' })).status,
  200,
  'the default lets an agent work'
)

// Another member cannot see or remove it; revoking cuts the agent off.
const other = await member(adminToken, 'editor', 'other')
assert.equal((await call('GET', '/api/me/agents', null, other.token)).grants.length, 0)
await assert.rejects(
  call('DELETE', `/api/me/agents/${listed.grants[0].id}`, null, other.token),
  /404/
)
await call('DELETE', `/api/me/agents/${listed.grants[0].id}`, null, designer.token)
assert.equal(
  (await mcp(refreshed.body.access_token, { jsonrpc: '2.0', id: 11, method: 'ping' })).status,
  401
)

app.close()
console.log('agents: all checks passed')
