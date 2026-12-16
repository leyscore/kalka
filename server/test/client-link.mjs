// Client links: a prototype anyone opens without an account, and the comments they leave on it,
// which wait for an editor's Kalka as a viewer's comments do.
//   KALKA_URL=http://localhost:8787 node test/client-link.mjs
import assert from 'node:assert/strict'
import WebSocket from 'ws'

import { admin, BASE, call, member } from './lib.mjs'

const dec = new TextDecoder()
const SETTLE = Number(process.env.KALKA_E2E_SETTLE ?? 300)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function readAction(buf) {
  const b = new Uint8Array(buf)
  if (b[0] !== 1) return null
  let at = 1
  const text = () => { const n = b[at]; const value = dec.decode(b.subarray(at + 1, at + 1 + n)); at += 1 + n; return value }
  const namespace = text()
  const peer = text()
  return { namespace, peer, payload: b.subarray(at) }
}

function readComment(payload) {
  let at = 0
  const text = () => { const n = payload[at]; const value = dec.decode(payload.subarray(at + 1, at + 1 + n)); at += 1 + n; return value }
  const id = text()
  const userId = text()
  const name = text()
  return { id, userId, name, body: JSON.parse(dec.decode(payload.subarray(at))) }
}

async function socket(token, documentId) {
  const { url } = await call('POST', `/api/documents/${documentId}/ticket`, {}, token)
  const ws = new WebSocket(url)
  ws.binaryType = 'arraybuffer'
  const frames = []
  ws.on('message', (data) => { const frame = readAction(data); if (frame) frames.push(frame) })
  await new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject) })
  await wait(SETTLE)
  return { frames, close: () => ws.close(), comments: () => frames.filter((f) => f.namespace === 'srv-comment').map((f) => readComment(f.payload)) }
}

async function put(path, body, token) {
  const res = await fetch(BASE + path, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) })
  return { status: res.status, data: await res.json().catch(() => ({})) }
}

async function anonymous(method, path, body) {
  const res = await fetch(BASE + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
  const text = await res.text()
  let data = text
  try { data = JSON.parse(text) } catch {}
  return { status: res.status, data, headers: res.headers }
}

const prototype = {
  version: 1,
  name: 'Landing',
  pageId: '0:1',
  start: '1:2',
  screens: [
    { id: '1:2', name: 'Home', width: 1440, height: 900, html: '<!doctype html><html><body><div data-kalka-node-id="1:2"><a data-kalka-node-id="1:5">Pricing</a></div></body></html>' },
    { id: '1:9', name: 'Pricing', width: 1440, height: 900, html: '<!doctype html><html><body><div data-kalka-node-id="1:9">Plans</div></body></html>' }
  ],
  links: [{ screen: '1:2', node: '1:5', target: { kind: 'screen', id: '1:9' } }],
  tuning: {
    controls: [{ id: 'spacing', label: 'Spacing', min: 0.5, max: 2, step: 0.5, value: 1, stops: [{ value: 0.5, css: { '--space-16': '8px' } }, { value: 1, css: { '--space-16': '16px' } }] }],
    presets: [{ id: 'airy', name: 'Airy', values: { spacing: 2 } }]
  }
}

// Swatches, a switch and a list of choices travel with the sliders; a swatch colour is a colour.
const swatches = { type: 'swatches', id: 'brand', label: 'Brand', value: 'blue', options: [{ id: 'blue', label: 'Blue', color: '#2f5bea', css: { '--brand': '#2f5bea' } }, { id: 'green', label: 'Green', color: 'hsl(140 60% 40%)', css: { '--brand': 'hsl(140 60% 40%)' } }] }
const toggle = { type: 'toggle', id: 'dark', label: 'Dark', value: 'off', options: [{ id: 'off', label: 'Off', css: {} }, { id: 'on', label: 'On', css: { '--bg': '#111' } }] }
const choice = { type: 'choice', id: 'font', label: 'Font', value: 'a', options: [{ id: 'a', label: 'Inter', css: { '--font': 'Inter' } }, { id: 'b', label: 'Lora', css: { '--font': 'Lora' } }] }
prototype.tuning.controls.push(swatches, toggle, choice)
prototype.tuning.presets.push({ id: 'night', name: 'Night', values: { dark: 'on', brand: 'green' } })

const root = await admin()
const maker = await member(root.token, 'editor', 'maker')
const reader = await member(root.token, 'viewer', 'reader')
const document = await call('POST', '/api/documents', { name: 'Client link' }, maker.token)

// Off at first.
let status = await call('GET', `/api/documents/${document.id}/client`, undefined, maker.token)
assert.deepEqual(status, { enabled: false, url: null, updatedAt: null, comments: 0 })

// Viewers cannot share a file they only view, and a malformed prototype is refused.
assert.equal((await put(`/api/documents/${document.id}/client`, prototype, reader.token)).status, 403)
assert.equal((await put(`/api/documents/${document.id}/client`, { ...prototype, screens: [] }, maker.token)).status, 400)
assert.equal((await put(`/api/documents/${document.id}/client`, { ...prototype, links: [{ screen: '1:2', node: '1:5', target: { kind: 'url', url: 'javascript:alert(1)' } }] }, maker.token)).status, 400)
assert.equal((await put(`/api/documents/${document.id}/client`, 'not json', maker.token)).status, 400)
const badColor = { ...swatches, options: [swatches.options[0], { ...swatches.options[1], color: 'red;background:url(x)' }] }
assert.equal((await put(`/api/documents/${document.id}/client`, { ...prototype, tuning: { ...prototype.tuning, controls: [badColor] } }, maker.token)).status, 400)

// An editor turns it on: the link has an address under /p/.
const opened = await put(`/api/documents/${document.id}/client`, prototype, maker.token)
assert.equal(opened.status, 200, JSON.stringify(opened.data))
assert.equal(opened.data.enabled, true)
const link = new URL(opened.data.url)
assert.match(link.pathname, /^\/p\/[a-z0-9]{32}$/)

// Sending it again keeps the address.
const again = await put(`/api/documents/${document.id}/client`, { ...prototype, name: 'Landing v2' }, maker.token)
assert.equal(again.data.url, opened.data.url)

// Anyone opens the page and its prototype, without an account.
const page = await anonymous('GET', link.pathname)
assert.equal(page.status, 200)
assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/)
assert.match(page.data, /id="client"/)
assert.match(page.data, /data-name="Client link"/)
const served = await anonymous('GET', `${link.pathname}/prototype`)
assert.equal(served.status, 200)
assert.equal(served.data.name, 'Landing v2')
assert.equal(served.data.screens.length, 2)

// An editor in the room receives a client's comment at once, stamped as a client's.
const editor = await socket(maker.token, document.id)
const visitor = 'abcdefghij0123456789abcd'
const bad = await anonymous('POST', `${link.pathname}/comments`, { visitor, name: 'Ada', text: 'Hi', screenId: 'nope', x: 1, y: 2 })
assert.equal(bad.status, 409, 'a comment on a screen the prototype does not have is refused')
const posted = await anonymous('POST', `${link.pathname}/comments`, { visitor, name: 'Ada Client', text: 'Make the title bigger', screenId: '1:2', x: 120, y: 48 })
assert.equal(posted.status, 201)
assert.equal(posted.data.mine, true)
await wait(SETTLE)
const received = editor.comments()
assert.equal(received.length, 1)
assert.equal(received[0].userId, `client:${visitor}`)
assert.equal(received[0].name, 'Ada Client')
const [op] = received[0].body.ops
assert.equal(op.op, 'add')
assert.deepEqual(op.anchor, { pageId: '0:1', nodeId: '1:2', x: 120, y: 48 })
assert.equal(op.text, 'Make the title bigger')
editor.close()

// The comment waits for editors who open the file later, until one writes it in.
const later = await socket(maker.token, document.id)
assert.equal(later.comments().length, 1)
later.close()

// The link's page lists it, marked as theirs for the client who wrote it only.
const mine = await anonymous('GET', `${link.pathname}/comments?visitor=${visitor}`)
assert.equal(mine.data.length, 1)
assert.equal(mine.data[0].mine, true)
const others = await anonymous('GET', `${link.pathname}/comments?visitor=zzzzzzzzzzzzzzzzzzzzzzzz`)
assert.equal(others.data[0].mine, undefined)
status = await call('GET', `/api/documents/${document.id}/client`, undefined, maker.token)
assert.equal(status.comments, 1)

// Turning it off: the address stops working, and turning it on again gives a new one.
const closed = await call('DELETE', `/api/documents/${document.id}/client`, undefined, maker.token)
assert.equal(closed.enabled, false)
const gone = await anonymous('GET', link.pathname)
assert.equal(gone.status, 404)
assert.match(gone.data, /data-off="true"/)
assert.equal((await anonymous('GET', `${link.pathname}/prototype`)).status, 404)
assert.equal((await anonymous('POST', `${link.pathname}/comments`, { visitor, name: 'Ada', text: 'Still there?', screenId: '1:2', x: 0, y: 0 })).status, 404)
const reopened = await put(`/api/documents/${document.id}/client`, prototype, maker.token)
assert.notEqual(reopened.data.url, opened.data.url)
assert.equal(reopened.data.comments, 0)

// A file in the trash takes its link down with it.
await call('DELETE', `/api/documents/${document.id}`, undefined, maker.token)
assert.equal((await anonymous('GET', new URL(reopened.data.url).pathname)).status, 404)

console.log('client-link: ok')
