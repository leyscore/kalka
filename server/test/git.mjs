// A file linked to a folder of a GitHub repository, against a small fake of GitHub's REST API:
// linking commits the file there, a push sends only what changed and deletes only Kalka's own
// files, a commit made on GitHub blocks the next push until it is pulled, and a signed webhook
// pulls it as a version Kalka applies.
//   KALKA_URL=http://localhost:8787 node test/git.mjs
import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { createServer } from 'node:http'

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

import { BASE, admin, call, member } from './lib.mjs'

// ---------- A fake GitHub: one repository, trees kept as flat maps of path to blob hash ----------

const blobs = new Map()
const trees = new Map()
const commits = new Map()
const refs = new Map()
const calls = []

const blobSha = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
const putBlob = (bytes) => {
  const sha = blobSha(bytes)
  blobs.set(sha, bytes)
  return sha
}
let counter = 0
const putTree = (files) => {
  const sha = createHash('sha1').update(`tree ${++counter}`).digest('hex')
  trees.set(sha, files)
  return sha
}
const putCommit = (tree, parents, message) => {
  const sha = createHash('sha1').update(`commit ${++counter}`).digest('hex')
  commits.set(sha, { tree, parents, message })
  return sha
}
/** Commits files to main by hand, as someone using Git would. */
function commitOnGitHub(change, message) {
  const head = commits.get(refs.get('main'))
  const files = new Map(trees.get(head.tree))
  for (const [path, text] of Object.entries(change)) {
    if (text === null) files.delete(path)
    else files.set(path, putBlob(Buffer.from(text)))
  }
  refs.set('main', putCommit(putTree(files), [refs.get('main')], message))
  return refs.get('main')
}
const headFiles = () => trees.get(commits.get(refs.get('main')).tree)
const fileText = (path) => {
  const sha = headFiles().get(path)
  return sha ? blobs.get(sha).toString() : null
}

refs.set('main', putCommit(putTree(new Map([['README.md', putBlob(Buffer.from('# Site\n'))]])), [], 'Initial commit'))

/** A tree id names a whole tree and, after a `|`, one of its folders. */
function listTree(id, recursive) {
  const [root, prefix = ''] = id.split('|')
  const files = trees.get(root)
  if (!files) return null
  const entries = new Map()
  for (const [path, sha] of files) {
    if (!path.startsWith(prefix)) continue
    const rest = path.slice(prefix.length)
    if (recursive || !rest.includes('/')) entries.set(rest, { path: rest, mode: '100644', type: 'blob', sha })
    else {
      const dir = rest.split('/')[0]
      entries.set(dir, { path: dir, mode: '040000', type: 'tree', sha: `${root}|${prefix}${dir}/` })
    }
  }
  return { sha: id, tree: [...entries.values()], truncated: false }
}

function github(method, path, body) {
  const route = path.replace(/^\/repos\/acme\/site/, '')
  if (route === path) return [404, { message: 'Not Found' }]
  let match
  if (method === 'GET' && (match = /^\/git\/ref\/heads\/(.+)$/.exec(route))) {
    const sha = refs.get(decodeURIComponent(match[1]))
    return sha ? [200, { object: { sha } }] : [404, { message: 'Not Found' }]
  }
  if (method === 'GET' && (match = /^\/git\/commits\/(\w+)$/.exec(route))) {
    const commit = commits.get(match[1])
    return commit ? [200, { sha: match[1], tree: { sha: commit.tree } }] : [404, {}]
  }
  if (method === 'GET' && (match = /^\/git\/trees\/([^?]+)(\?recursive=1)?$/.exec(route))) {
    const tree = listTree(decodeURIComponent(match[1]), Boolean(match[2]))
    return tree ? [200, tree] : [404, {}]
  }
  if (method === 'GET' && (match = /^\/git\/blobs\/(\w+)$/.exec(route))) {
    const bytes = blobs.get(match[1])
    return bytes ? [200, { sha: match[1], content: bytes.toString('base64'), encoding: 'base64' }] : [404, {}]
  }
  if (method === 'POST' && route === '/git/blobs') return [201, { sha: putBlob(Buffer.from(body.content, 'base64')) }]
  if (method === 'POST' && route === '/git/trees') {
    const files = new Map(trees.get(body.base_tree))
    for (const entry of body.tree) {
      if (entry.sha === null) files.delete(entry.path)
      else files.set(entry.path, entry.content !== undefined ? putBlob(Buffer.from(entry.content)) : entry.sha)
    }
    return [201, { sha: putTree(files) }]
  }
  if (method === 'POST' && route === '/git/commits') return [201, { sha: putCommit(body.tree, body.parents, body.message) }]
  if (method === 'PATCH' && (match = /^\/git\/refs\/heads\/(.+)$/.exec(route))) {
    const branch = decodeURIComponent(match[1])
    if (!commits.get(body.sha).parents.includes(refs.get(branch))) return [422, { message: 'Update is not a fast forward' }]
    refs.set(branch, body.sha)
    return [200, { object: { sha: body.sha } }]
  }
  return [404, { message: 'Not Found' }]
}

const fake = createServer((request, response) => {
  let text = ''
  request.on('data', (chunk) => (text += chunk))
  request.on('end', () => {
    const authorized = request.headers.authorization === 'Bearer test-token'
    const body = text ? JSON.parse(text) : undefined
    calls.push({ method: request.method, path: request.url, body })
    const [status, data] = authorized ? github(request.method, request.url, body) : [401, { message: 'Bad credentials' }]
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(data))
  })
})
await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve))
const api = `http://127.0.0.1:${fake.address().port}`

// ---------- The server ----------

const kalka = (files) => zipSync(Object.fromEntries(Object.entries(files).map(([path, value]) => [path, typeof value === 'string' ? strToU8(value) : value])))

async function putFile(token, id, files) {
  const response = await fetch(`${BASE}/api/documents/${id}/file`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: kalka(files) })
  assert.equal(response.status, 200)
}

async function pendingFiles(token, id) {
  const response = await fetch(`${BASE}/api/documents/${id}/pending`, { headers: { Authorization: `Bearer ${token}` } })
  if (response.status !== 200) return null
  return Object.fromEntries(Object.entries(unzipSync(new Uint8Array(await response.arrayBuffer()))).map(([path, bytes]) => [path, strFromU8(bytes)]))
}

function webhook(payload, secret = 'hook-secret', event = 'push') {
  const body = JSON.stringify(payload)
  const signature = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex')
  return fetch(`${BASE}/api/git/webhook`, { method: 'POST', headers: { 'X-GitHub-Event': event, 'X-Hub-Signature-256': signature, 'Content-Type': 'application/json' }, body })
}

const root = await admin()
const editor = await member(root.token, 'editor', 'gitter')
const doc = await call('POST', '/api/documents', { name: 'Landing' }, root.token)

// Without a token, a file cannot be linked.
await call('PUT', '/api/settings', { values: { KALKA_GITHUB_TOKEN: null, KALKA_GITHUB_API: null, KALKA_GITHUB_WEBHOOK_SECRET: null } }, root.token)
await assert.rejects(call('PUT', `/api/documents/${doc.id}/git`, { repo: 'acme/site' }, root.token), /409/)
const settings = await call('PUT', '/api/settings', { values: { KALKA_GITHUB_TOKEN: 'test-token', KALKA_GITHUB_API: api, KALKA_GITHUB_WEBHOOK_SECRET: 'hook-secret' } }, root.token)
assert.ok(settings.secretsSet.includes('KALKA_GITHUB_TOKEN'), 'the token is a secret')
assert.equal(settings.values.KALKA_GITHUB_TOKEN, undefined, 'the token never comes back')

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, 255])
await putFile(root.token, doc.id, {
  'project.json': '{"format":"kalka","version":1}\n',
  'pages/home.html': '<h1>Hello</h1>\n',
  'styles.css': 'body{}\n',
  'assets/images/a.png': png
})

// Only whoever made the file, or an administrator, links it; a bad repository name is refused.
await assert.rejects(call('PUT', `/api/documents/${doc.id}/git`, { repo: 'acme/site' }, editor.token), /403/)
await assert.rejects(call('PUT', `/api/documents/${doc.id}/git`, { repo: 'not a repo' }, root.token), /400/)
await assert.rejects(call('PUT', `/api/documents/${doc.id}/git`, { repo: 'acme/site', path: '../up' }, root.token), /400/)

// Linking to a folder GitHub does not have yet commits the file there, next to what the repo has.
let status = await call('PUT', `/api/documents/${doc.id}/git`, { repo: 'https://github.com/acme/site', path: '/design/' }, root.token)
assert.equal(status.link.repo, 'acme/site')
assert.equal(status.link.branch, 'main')
assert.equal(status.link.path, 'design')
assert.equal(status.link.error, null)
assert.equal(status.link.commit, refs.get('main'))
assert.equal(status.webhook, `${BASE}/api/git/webhook`)
assert.equal(fileText('design/pages/home.html'), '<h1>Hello</h1>\n')
assert.equal(fileText('README.md'), '# Site\n', 'the rest of the repository stays')
assert.deepEqual([...blobs.get(headFiles().get('design/assets/images/a.png'))], [...png], 'binary files arrive intact')
assert.equal(commits.get(refs.get('main')).message, 'Update Landing from Kalka')

// A save sends only what changed, and deletes Kalka's files the document dropped, not others.
commitOnGitHub({ 'design/README.md': 'Notes\n' }, 'Add notes')
await assert.doesNotReject(call('POST', `/api/documents/${doc.id}/git/pull`, null, root.token))
await putFile(root.token, doc.id, {
  'project.json': '{"format":"kalka","version":1}\n',
  'pages/home.html': '<h1>Hello again</h1>\n',
  'styles.css': 'body{}\n'
})
calls.length = 0
let result = await call('POST', `/api/documents/${doc.id}/git/push`, null, editor.token)
assert.equal(result.status, 'pushed')
const tree = calls.find((entry) => entry.method === 'POST' && entry.path.endsWith('/git/trees')).body.tree
assert.deepEqual(tree.map((entry) => entry.path).sort(), ['design/assets/images/a.png', 'design/pages/home.html'])
assert.equal(fileText('design/assets/images/a.png'), null, 'a dropped image goes')
assert.equal(fileText('design/README.md'), 'Notes\n', 'a file Kalka does not own stays')
result = await call('POST', `/api/documents/${doc.id}/git/push`, null, root.token)
assert.equal(result.status, 'unchanged')

// Someone commits on GitHub: a push would undo it, so it waits for a pull.
const theirs = commitOnGitHub({ 'design/pages/home.html': '<h1>Edited in Git</h1>\n' }, 'Edit by hand')
result = await call('POST', `/api/documents/${doc.id}/git/push`, null, root.token)
assert.equal(result.status, 'conflict')
assert.match(result.link.error, /Pull them first/)
assert.equal(refs.get('main'), theirs)

// GitHub's webhook: a wrong signature is refused, a ping answered, a push pulled.
assert.equal((await webhook({}, 'wrong')).status, 401)
assert.equal((await webhook({ zen: 'hi' }, 'hook-secret', 'ping')).status, 200)
const other = await webhook({ ref: 'refs/heads/other', after: theirs, repository: { full_name: 'acme/site' } })
assert.equal((await other.json()).scheduled, 0, 'another branch is not linked')
const hooked = await webhook({ ref: 'refs/heads/main', after: theirs, repository: { full_name: 'ACME/site' } })
assert.equal(hooked.status, 202)
assert.equal((await hooked.json()).scheduled, 1)
let pending = null
for (let tries = 0; tries < 50 && !pending; tries++) {
  await new Promise((resolve) => setTimeout(resolve, 200))
  pending = await pendingFiles(root.token, doc.id)
}
assert.ok(pending, 'the pulled folder waits for Kalka to apply it')
assert.equal(pending['pages/home.html'], '<h1>Edited in Git</h1>\n')
assert.equal(pending['README.md'], 'Notes\n')
const versions = await call('GET', `/api/documents/${doc.id}/versions`, null, root.token)
assert.ok(versions.some((version) => version.kind === 'restore' && /^Before pulling/.test(version.label)), 'the file as it was is kept')
status = await call('GET', `/api/documents/${doc.id}/git`, null, editor.token)
assert.equal(status.link.commit, theirs)
assert.equal(status.link.error, null)
const listed = await call('GET', `/api/documents/${doc.id}`, null, root.token)
assert.equal(listed.pending.by, 'GitHub')

// The server's own commit, echoed by the webhook, is not pulled again.
const again = await webhook({ ref: 'refs/heads/main', after: theirs, repository: { full_name: 'acme/site' } })
assert.equal((await again.json()).scheduled, 0)

// Unlinking leaves GitHub as it is.
status = await call('DELETE', `/api/documents/${doc.id}/git`, null, root.token)
assert.equal(status.link, null)
await assert.rejects(call('POST', `/api/documents/${doc.id}/git/push`, null, root.token), /404/)

await call('PUT', '/api/settings', { values: { KALKA_GITHUB_TOKEN: null, KALKA_GITHUB_API: null, KALKA_GITHUB_WEBHOOK_SECRET: null } }, root.token)
fake.close()
console.log('git: ok')
