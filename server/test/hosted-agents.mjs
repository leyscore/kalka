// Hosted agents: with nobody's Kalka connected, the server runs Kalka's tools on a document
// itself, and a member's open tab receives each edit live as a collaborator's.
//   KALKA_URL=http://localhost:8787 node test/hosted-agents.mjs
// Needs a server built with the hosted engine (`npm run gen` inside the Kalka repository); a
// server without it answers as before, and this suite says so and stops.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'

import { inflateSync } from 'fflate'
import WebSocket from 'ws'
import * as Y from 'yjs'

import { admin, BASE, call, member } from './lib.mjs'

const REDIRECT = 'http://127.0.0.1:33419/callback'
const SETTLE = Number(process.env.KALKA_E2E_SETTLE ?? 300)
const b64url = (bytes) => Buffer.from(bytes).toString('base64url')
const dec = new TextDecoder()

/** An agent the member allows through OAuth with PKCE; returns its access token. */
async function agentToken(session, name) {
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const registered = await fetch(BASE + '/oauth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: [REDIRECT] })
  })
  const client = await registered.json()
  const { redirect } = await call('POST', '/api/agents/authorize', { clientId: client.client_id, redirectUri: REDIRECT, codeChallenge: challenge }, session)
  const res = await fetch(BASE + '/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: new URL(redirect).searchParams.get('code'), client_id: client.client_id, redirect_uri: REDIRECT, code_verifier: verifier })
  })
  const body = await res.json()
  assert.equal(res.status, 200, JSON.stringify(body))
  return body.access_token
}

let rpcId = 0
async function rpc(token, method, params = {}) {
  const res = await fetch(BASE + '/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'Mcp-Protocol-Version': '2025-06-18', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params })
  })
  const text = await res.text()
  assert.equal(res.status, 200, text)
  const reply = JSON.parse(text)
  assert.equal(reply.error, undefined, text)
  return reply.result
}

const tool = (token, name, args = {}) => rpc(token, 'tools/call', { name, arguments: args })
const textOf = (result) => result.content?.find((part) => part.type === 'text')?.text ?? ''
const json = (result) => JSON.parse(textOf(result))

/** The first object anywhere in a tool's JSON answer whose name is this one. */
function named(value, name) {
  if (!value || typeof value !== 'object') return undefined
  if (!Array.isArray(value) && value.name === name && typeof value.id === 'string') return value
  for (const child of Object.values(value)) {
    const found = named(child, name)
    if (found) return found
  }
  return undefined
}

/** A member's open tab: the room's frames, and the peers that sent Yjs updates. */
async function tab(session, documentId) {
  const { url } = await call('POST', `/api/documents/${documentId}/ticket`, {}, session)
  const doc = new Y.Doc()
  const ws = new WebSocket(url)
  ws.binaryType = 'arraybuffer'
  const state = { doc, senders: [] }
  const snapshot = []
  const updates = []
  let loaded
  const ready = new Promise((resolve) => (loaded = resolve))
  ws.on('message', (data) => {
    const b = new Uint8Array(data)
    if (b[0] !== 1) return
    let at = 1
    const s = () => { const n = b[at++]; const v = dec.decode(b.subarray(at, at + n)); at += n; return v }
    const ns = s()
    const peer = s()
    const payload = b.subarray(at)
    if (ns === 'srv-load') {
      if (payload[0] === 1) snapshot.push(payload.subarray(1))
      if (payload[0] === 2) updates.push(new Uint8Array(payload.subarray(1)))
      if (payload[0] === 3) {
        if (snapshot.length) Y.applyUpdateV2(doc, inflateSync(Buffer.concat(snapshot)), 'remote')
        for (const update of updates) Y.applyUpdateV2(doc, update, 'remote')
        loaded()
      }
    }
    if (ns === 'yjs-update') {
      state.senders.push(peer)
      Y.applyUpdateV2(doc, new Uint8Array(payload), 'remote')
    }
  })
  await new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject) })
  await ready
  state.close = () => new Promise((resolve) => { ws.once('close', resolve); ws.close() })
  return state
}

const { token: adminToken } = await admin()
const designer = await member(adminToken, 'editor', 'baker')
const token = await agentToken(designer.token, 'Hosted test agent')

// No app is connected: the agent sees the hosted server, documents first.
const listed = await rpc(token, 'tools/list')
const names = listed.tools.map((entry) => entry.name)
if (!names.includes('list_documents')) {
  console.log('[skip] This server has no hosted engine: agents need the Kalka app here.')
  process.exit(0)
}
assert.ok(names.includes('create_document') && names.includes('write_html') && names.includes('set_fill'))
assert.ok(!names.includes('eval'), 'tools that run code in an editor are not hosted')

// The testers' flow on a new document.
const created = json(await tool(token, 'create_document', { name: 'Boulangerie' }))
const documentId = created.id ?? named(created, 'Boulangerie')?.id
assert.ok(documentId, JSON.stringify(created))
const documents = json(await tool(token, 'list_documents'))
assert.ok(JSON.stringify(documents).includes(documentId))

const open = await tab(designer.token, documentId)
const html = await tool(token, 'write_html', {
  document_id: documentId,
  html: '<div id="Accueil" style="display:flex;flex-direction:column;width:390px;padding:24px;gap:16px;background:#fff6e5"><h1>Boulangerie Ley</h1><button id="Commander" style="background:#c08040;color:#fff;padding:12px 20px">Commander</button></div>'
})
assert.notEqual(html.isError, true, textOf(html))
assert.equal(html._meta?.['kalka/layout'], 'pending', 'boxes wait for a browser to lay them out')
await new Promise((resolve) => setTimeout(resolve, SETTLE))
assert.ok(open.senders.some((peer) => peer.startsWith('agent:')), 'the open tab receives the agent’s edit')

const accueil = named(json(await tool(token, 'find_nodes', { document_id: documentId, name: 'Accueil' })), 'Accueil')
assert.ok(accueil, 'the artboard is there')
const children = json(await tool(token, 'node_children', { document_id: documentId, id: accueil.id }))
const commander = named(children, 'Commander')
assert.ok(commander, 'its layers are listed')

const sent = open.senders.length
const fill = await tool(token, 'set_fill', { document_id: documentId, id: commander.id, color: '#704020' })
assert.notEqual(fill.isError, true, textOf(fill))
await new Promise((resolve) => setTimeout(resolve, SETTLE))
assert.ok(open.senders.length > sent, 'the fill reaches the open tab')

const collection = json(await tool(token, 'create_collection', { document_id: documentId, name: 'Couleurs' }))
await tool(token, 'create_variable', { document_id: documentId, name: 'Farine', type: 'COLOR', collection_id: collection.id, value: '#FFF6E5' })
assert.match(textOf(await tool(token, 'find_variables', { document_id: documentId, query: 'Farine' })), /Farine/)

// The edits are the room's: a tab that opens later reads them back.
await open.close()
const later = await tab(designer.token, documentId)
assert.ok(later.doc.share.size > 0, 'the room keeps the document')
await later.close()
const again = named(json(await tool(token, 'find_nodes', { document_id: documentId, name: 'Commander' })), 'Commander')
assert.equal(again?.id, commander.id, 'the agent finds the same layer on its next call')

// Screenshots need a browser: with BROWSER bound they come back as an image; without it, the
// agent reads what to do.
const shot = await tool(token, 'get_screenshot', { document_id: documentId, id: accueil.id })
if (shot.isError) assert.match(textOf(shot), /Kalka/)
else assert.equal(shot.content[0].type, 'image')

// A viewer reads but does not write.
const viewer = await member(adminToken, 'viewer', 'reader')
const viewerToken = await agentToken(viewer.token, 'Viewer agent')
const viewerTools = (await rpc(viewerToken, 'tools/list')).tools.map((entry) => entry.name)
assert.ok(viewerTools.includes('list_documents'))
const readable = await tool(viewerToken, 'find_nodes', { document_id: documentId, name: 'Commander' })
if (readable.isError) assert.match(textOf(readable), /document/i, 'or the document is not shared with a viewer')
else {
  const refused = await tool(viewerToken, 'set_fill', { document_id: documentId, id: commander.id, color: '#000000' })
  assert.equal(refused.isError, true)
  assert.match(textOf(refused), /only view/)
}
const viewerCreate = await rpc(viewerToken, 'tools/call', { name: 'create_document', arguments: { name: 'Nope' } }).catch((error) => error)
assert.ok(viewerCreate instanceof Error || viewerCreate.isError === true, 'a viewer cannot create documents')

console.log('hosted agents: ok')
