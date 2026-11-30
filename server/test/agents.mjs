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
  const res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) })
  return { status: res.status, body: await res.json() }
}

async function mcp(token, body, headers = {}) {
  const res = await fetch(BASE + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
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

// Registration refuses addresses that could run code, and takes loopback and https ones.
const bad = await fetch(BASE + meta.registration_endpoint.replace(/^https?:\/\/[^/]+/, ''), {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Bad', redirect_uris: ['javascript:alert(1)'] })
})
assert.equal(bad.status, 400)
const registered = await fetch(BASE + '/oauth/register', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Test agent', redirect_uris: [REDIRECT] })
})
assert.equal(registered.status, 201)
const client = await registered.json()

// The consent page opens only for the client's own redirect address.
const page = await fetch(`${BASE}/oauth/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=${encodeURIComponent(REDIRECT)}&code_challenge=${challenge}&code_challenge_method=S256&state=xyz`)
assert.equal(page.status, 200)
assert.match(await page.text(), /Test agent/)
const elsewhere = await fetch(`${BASE}/oauth/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=${encodeURIComponent('https://evil.example/cb')}&code_challenge=${challenge}&code_challenge_method=S256`)
assert.match(await elsewhere.text(), /not valid/)
await assert.rejects(call('POST', '/api/agents/authorize', { clientId: client.client_id, redirectUri: 'https://evil.example/cb', codeChallenge: challenge }, designer.token), /400/)

// The member allows it; the code works once, with the right verifier only.
const { redirect } = await call('POST', '/api/agents/authorize', { clientId: client.client_id, redirectUri: REDIRECT, codeChallenge: challenge, state: 'xyz' }, designer.token)
const back = new URL(redirect)
assert.equal(back.origin + back.pathname, REDIRECT)
assert.equal(back.searchParams.get('state'), 'xyz')
const code = back.searchParams.get('code')
const wrong = await form('/oauth/token', { grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: REDIRECT, code_verifier: b64url(randomBytes(32)) })
assert.equal(wrong.body.error, 'invalid_grant')
const { redirect: again } = await call('POST', '/api/agents/authorize', { clientId: client.client_id, redirectUri: REDIRECT, codeChallenge: challenge }, designer.token)
const exchanged = await form('/oauth/token', { grant_type: 'authorization_code', code: new URL(again).searchParams.get('code'), client_id: client.client_id, redirect_uri: REDIRECT, code_verifier: verifier })
assert.equal(exchanged.status, 200, JSON.stringify(exchanged.body))
const tokens = exchanged.body
assert.equal(tokens.token_type, 'Bearer')
const reused = await form('/oauth/token', { grant_type: 'authorization_code', code: new URL(again).searchParams.get('code'), client_id: client.client_id, redirect_uri: REDIRECT, code_verifier: verifier })
assert.equal(reused.body.error, 'invalid_grant', 'a code works once')

// Kalka is not connected yet: the agent gets a JSON-RPC error that says what to do.
const offline = await mcp(tokens.access_token, { jsonrpc: '2.0', id: 7, method: 'tools/list' })
assert.equal(offline.status, 503)
const offlineBody = JSON.parse(offline.text)
assert.equal(offlineBody.id, 7)
assert.match(offlineBody.error.message, /Remote agents/)

// The app connects with a one-use ticket and answers; long bodies travel in parts.
const { ticket } = await call('POST', '/api/agents/relay-ticket', {}, designer.token)
const app = new WebSocket(`${BASE.replace(/^http/, 'ws')}/agents/relay?ticket=${ticket}`)
await new Promise((resolve, reject) => { app.once('open', resolve); app.once('error', reject) })
const seen = []
const LONG = 'x'.repeat(600 * 1024)
const incoming = new Map()
app.on('message', (raw) => {
  const message = JSON.parse(String(raw))
  if (message.type === 'part') {
    const entry = incoming.get(message.id)
    entry.parts[message.index] = message.data
    if (entry.parts.filter((part) => part !== undefined).length === entry.message.parts) answer(entry.message, entry.parts.join(''))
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
    app.send(JSON.stringify({ type: 'response', id: message.id, status: 200, headers: { 'content-type': 'image/png' }, base64: true, body: Buffer.from('PNG!').toString('base64') }))
    return
  }
  const text = JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { echo: request.method, long: request.method === 'big' ? LONG : '' } })
  const head = { type: 'response', id: message.id, status: 200, headers: { 'content-type': 'application/json', 'mcp-session-id': 'session-1' } }
  if (text.length < 200 * 1024) { app.send(JSON.stringify({ ...head, body: text })); return }
  const parts = []
  for (let i = 0; i < text.length; i += 256 * 1024) parts.push(text.slice(i, i + 256 * 1024))
  app.send(JSON.stringify({ ...head, parts: parts.length }))
  parts.forEach((data, index) => app.send(JSON.stringify({ type: 'part', id: message.id, index, data })))
}
const refused = await new Promise((resolve) => {
  const second = new WebSocket(`${BASE.replace(/^http/, 'ws')}/agents/relay?ticket=${ticket}`)
  second.once('unexpected-response', (_request, response) => resolve(response.statusCode))
  second.once('open', () => { second.close(); resolve(101) })
})
assert.equal(refused, 401, 'a ticket works once')

const answered = await mcp(tokens.access_token, { jsonrpc: '2.0', id: 8, method: 'tools/list' }, { 'Mcp-Protocol-Version': '2025-06-18' })
assert.equal(answered.status, 200, answered.text)
assert.equal(JSON.parse(answered.text).result.echo, 'tools/list')
assert.equal(answered.headers.get('mcp-session-id'), 'session-1')
assert.equal(seen.at(-1).headers['mcp-protocol-version'], '2025-06-18')
assert.equal(seen.at(-1).headers.authorization, undefined, 'the agent’s token never reaches the app')
assert.equal(seen.at(-1).agent?.name, 'Test agent', 'the app learns which allowed agent is working')
const big = await mcp(tokens.access_token, { jsonrpc: '2.0', id: 9, method: 'big', params: { pad: 'y'.repeat(300 * 1024) } })
assert.equal(JSON.parse(big.text).result.long.length, LONG.length, 'long answers come back whole')
assert.equal(JSON.parse(seen.at(-1).body ?? 'null'), null, 'a long request travels in parts')

// Files a tool returned are served through the relay.
const file = await fetch(`${BASE}/agents/assets/${designer.user.id}/${'a'.repeat(32)}.png`)
assert.equal(file.status, 200)
assert.equal(Buffer.from(await file.arrayBuffer()).toString(), 'PNG!')

// The member sees the agent; a refresh token rotates.
const listed = await call('GET', '/api/me/agents', null, designer.token)
assert.equal(listed.connected, true)
assert.equal(listed.grants.length, 1)
assert.equal(listed.grants[0].clientName, 'Test agent')
const refreshed = await form('/oauth/token', { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id })
assert.equal(refreshed.status, 200)
const stale = await form('/oauth/token', { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id })
assert.equal(stale.body.error, 'invalid_grant', 'the old refresh token stops working')
assert.equal((await mcp(tokens.access_token, { jsonrpc: '2.0', id: 10, method: 'ping' })).status, 401, 'the old access token too')

// Another member cannot see or remove it; revoking cuts the agent off.
const other = await member(adminToken, 'editor', 'other')
assert.equal((await call('GET', '/api/me/agents', null, other.token)).grants.length, 0)
await assert.rejects(call('DELETE', `/api/me/agents/${listed.grants[0].id}`, null, other.token), /404/)
await call('DELETE', `/api/me/agents/${listed.grants[0].id}`, null, designer.token)
assert.equal((await mcp(refreshed.body.access_token, { jsonrpc: '2.0', id: 11, method: 'ping' })).status, 401)

app.close()
console.log('agents: all checks passed')
