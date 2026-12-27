// Kalka on a phone: several computers stay connected, a phone reaches the one it names through the
// relay, and nothing but its own member's computers. Two stand-in apps answer on WebSockets.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

import WebSocket from 'ws'

import { admin, BASE, call, member } from './lib.mjs'

const secret = () => randomBytes(24).toString('base64url')
const PNG = Buffer.from('PNG!').toString('base64')

/** An app on a computer: answers from `on(message)`, or stays silent when it returns nothing. */
async function connect(token, device, on) {
  const { ticket } = await call('POST', '/api/agents/relay-ticket', device ? { device } : {}, token)
  const socket = new WebSocket(`${BASE.replace(/^http/, 'ws')}/agents/relay?ticket=${ticket}`)
  const app = { socket, seen: [], closed: null }
  const parts = new Map()
  const answer = (message, body) => {
    app.seen.push({ ...message, body })
    const reply = on({ ...message, body })
    if (reply) socket.send(JSON.stringify({ type: 'response', id: message.id, status: 200, headers: { 'content-type': 'application/json' }, ...reply }))
  }
  socket.on('message', (raw) => {
    const message = JSON.parse(String(raw))
    if (message.type === 'request' && message.parts) return parts.set(message.id, { message, all: [] })
    if (message.type === 'request') return answer(message, message.body)
    const entry = parts.get(message.id)
    entry.all[message.index] = message.data
    if (entry.all.filter(Boolean).length === entry.message.parts) answer(entry.message, entry.all.join(''))
  })
  socket.on('close', (code) => { app.closed = code })
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject) })
  // Under `wrangler dev`, a line on which nothing was ever said is not told that it was closed.
  socket.send('hello')
  return app
}
const until = async (test, what) => {
  for (let i = 0; i < 100; i++) { if (await test()) return; await new Promise((r) => setTimeout(r, 30)) }
  assert.fail(what)
}
async function phone(token, device, path, { method = 'GET', body, key = PHONE, name = 'iPhone de Zoé', headers = {} } = {}) {
  const res = await fetch(`${BASE}/api/me/devices/${device}/remote/v1${path}`, {
    method, body, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(key ? { 'X-Kalka-Phone': key } : {}), 'X-Kalka-Phone-Name': encodeURIComponent(name), ...headers }
  })
  return { status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()), get json() { return JSON.parse(this.bytes.toString() || 'null') } }
}
const PHONE = secret()
const MAC = { id: 'mac-0123456789abcdef', name: 'MacBook d’Étienne ✦', platform: 'mac' }
const PC = { id: 'pc-0123456789abcdef', name: 'Office', platform: 'windows' }

const { token: adminToken } = await admin()
const zoe = await member(adminToken, 'editor', 'zoe')
const other = await member(adminToken, 'editor', 'other')
const devices = async (token = zoe.token) => (await call('GET', '/api/me/devices', null, token)).devices

assert.deepEqual(await devices(), [], 'no computer yet')
assert.equal((await phone(zoe.token, MAC.id, '/state')).status, 503, 'a computer that is off')

// Two computers stay connected side by side, the last one first.
const echo = (from) => (m) => ({ body: JSON.stringify({ from, method: m.method, path: m.path, got: m.body.length }) })
const mac = await connect(zoe.token, MAC, echo('mac'))
const pc = await connect(zoe.token, PC, (m) => {
  if (m.path.includes('/image/')) return { headers: { 'content-type': 'image/png' }, base64: true, body: PNG }
  if (m.path.includes('/page')) return { headers: { 'content-type': 'text/html' }, body: '<script>1</script>' }
  if (m.path.includes('/svg')) return { headers: { 'content-type': 'image/svg+xml' }, body: '<svg/>' }
  if (m.path.includes('/quiet')) return { status: 204, body: '' }
  if (m.path.includes('/silent')) return null
  return echo('pc')(m)
})
assert.deepEqual(await devices(), [PC, MAC])
assert.deepEqual(await devices(other.token), [], 'nobody else sees them')
assert.equal(mac.closed, null)

// A request goes to the computer it names, with the phone and never the session.
const state = await phone(zoe.token, MAC.id, '/state?after=4&wait=25', { headers: { Cookie: 'a=b' } })
assert.deepEqual([state.status, state.json.from, state.json.path], [200, 'mac', '/remote/v1/state?after=4&wait=25'])
const asked = mac.seen.at(-1)
assert.deepEqual(Object.keys(asked.headers), ['content-type'])
assert.equal(asked.agent, undefined)
assert.match(asked.phone.id, /^[a-f0-9]{32}$/)
assert.equal(asked.phone.name, 'iPhone de Zoé')
assert.match(asked.phone.code, /^\d{4}$/)
assert.equal(state.headers.get('x-kalka-phone-code'), asked.phone.code, 'the same code on both screens')
assert.ok(!JSON.stringify(asked).includes(PHONE) && !JSON.stringify(asked).includes(zoe.token), 'the computer never sees a secret')
assert.equal(state.headers.get('cache-control'), 'no-store')
assert.equal((await phone(zoe.token, PC.id, '/state')).json.from, 'pc')
assert.equal(pc.seen.at(-1).phone.id, asked.phone.id, 'one phone, one id')
await phone(zoe.token, MAC.id, '/state', { key: secret(), name: 'a\n\u202Eb'.repeat(80) })
assert.notEqual(mac.seen.at(-1).phone.id, asked.phone.id)
assert.match(mac.seen.at(-1).phone.name, /^(ab){30}$/, 'a name shown on the computer holds only its letters')

// Pictures go up in parts and come down as they are.
const long = JSON.stringify({ key: 'k', picture: 'x'.repeat(900 * 1024) })
assert.equal((await phone(zoe.token, MAC.id, '/talk', { method: 'POST', body: long })).json.got, long.length)
const image = await phone(zoe.token, PC.id, '/image/i1?w=400')
assert.deepEqual([image.headers.get('content-type'), image.bytes.toString()], ['image/png', 'PNG!'])
assert.equal((await phone(zoe.token, PC.id, '/quiet')).status, 204)

// What it may not do.
assert.equal((await phone(null, MAC.id, '/state')).status, 401)
assert.equal((await phone(other.token, MAC.id, '/state')).status, 503, 'another member finds no such computer')
assert.equal((await phone(zoe.token, MAC.id, '/state', { key: null })).status, 400)
assert.equal((await phone(zoe.token, MAC.id, '/state', { method: 'DELETE' })).status, 405)
const reached = mac.seen.length
for (const path of ['/../../mcp', '/%2e%2e/mcp', '/state/%2F..', '/a/b/c/d/e', '/']) assert.ok((await phone(zoe.token, MAC.id, path)).status >= 400, path)
assert.equal(mac.seen.length, reached, 'none of these reached the computer')
assert.equal((await phone(zoe.token, PC.id, '/page')).status, 502, 'a page is never served')
assert.equal((await phone(zoe.token, PC.id, '/svg')).status, 502)
assert.equal((await phone(zoe.token, MAC.id, '/talk', { method: 'POST', body: 'x'.repeat(13 * 1024 * 1024) })).status, 413)

// The same computer again replaces itself only; one that leaves ends only what it was asked.
const again = await connect(zoe.token, MAC, echo('mac again'))
await until(() => mac.closed === 4000, 'the older line of that computer closes')
assert.equal(pc.closed, null)
assert.equal((await phone(zoe.token, MAC.id, '/state')).json.from, 'mac again')
const silent = phone(zoe.token, PC.id, '/silent')
await until(() => pc.seen.at(-1)?.path.includes('/silent'), 'asked')
// Another computer cannot answer for it.
again.socket.send(JSON.stringify({ type: 'response', id: pc.seen.at(-1).id, status: 200, headers: { 'content-type': 'application/json' }, body: '"forged"' }))
again.socket.close()
await until(async () => (await devices()).length === 1, 'the closed one leaves the list')
pc.socket.close()
assert.equal((await silent).status, 503)

// An app from before devices had names works as it did, and is no computer a phone can name.
const old = await connect(zoe.token, null, echo('old'))
assert.equal((await call('GET', '/api/me/agents', null, zoe.token)).connected, true)
assert.deepEqual((await devices()).map((d) => d.id), [''])
const badName = await connect(zoe.token, { id: '../x', name: 'x', platform: 'mac' }, echo('bad'))
await until(() => old.closed === 4000, 'a device it cannot read counts as none')

// Eight computers at most: the oldest makes room.
const many = []
for (let i = 0; i < 9; i++) many.push(await connect(zoe.token, { id: `many-0123456789-${i}`, name: `C${i}`, platform: 'linux' }, echo(`c${i}`)))
assert.equal((await devices()).length, 8)
await until(() => many[0].closed === 4001, 'the first of them made room')
for (const app of [...many, badName]) app.socket.close()
await until(async () => (await devices()).length === 0, 'all left')

console.log('phone: all checks passed')
