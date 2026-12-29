// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// A pretend GitHub: the few questions Kalka asks it, answered from a real git repository.
// `node hub.mjs <folder of a site> <bare repository to make>`. With `GITHUB_API`, the description GitHub gives of itself
// (github/rest-api-description), a question that is not one of its own is refused.
// What a person or the network does is asked for at `/pretend/…`.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'

const [from, repo] = process.argv.slice(2)
const who = { GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@example.org', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@example.org' }
let clock = 1798000000
// No two commits are of the same second: made again, one is another.
const git = (args, input, env) => execFileSync('git', ['--git-dir', repo, ...args], { input, env: { ...process.env, ...who, GIT_COMMITTER_DATE: `${clock++} +0000`, ...env }, maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'ignore'] })
const say = (...args) => git(args).toString().trim()
execFileSync('git', ['init', '-q', '--bare', '-b', 'main', repo])
execFileSync('git', ['--git-dir', repo, '--work-tree', from, 'add', '-A', '.'], { cwd: from })
say('update-ref', 'refs/heads/main', say('commit-tree', say('write-tree'), '-m', 'First'))

const spec = process.env.GITHUB_API && JSON.parse(readFileSync(process.env.GITHUB_API, 'utf8')).paths
const known = spec && Object.entries(spec).map(([p, v]) => [new RegExp('^' + p.replace(/\{(ref|path)\}/g, '.+').replace(/\{[^}]+\}/g, '[^/]+') + '$'), v])
/** What is wrong with a question, by GitHub's own description. */
function wrong(method, path, query, body) {
  if (!spec) return
  const found = known.filter(([r, v]) => r.test(path) && v[method.toLowerCase()]).map(([, v]) => v[method.toLowerCase()])
  if (!found.length) return `no ${method} ${path}`
  const names = found.flatMap((o) => (o.parameters ?? []).map((p) => p.name ?? p.$ref.split('/').pop()))
  for (const q of query.keys()) if (!names.includes(q) && !names.includes(q.replace('_', '-'))) return `no ?${q} for ${path}`
  const of = found[0].requestBody?.content?.['application/json']?.schema
  if (!body) return
  if (!of) return `no body for ${path}`
  for (const k of of.required ?? []) if (!(k in body)) return `${k} is missing`
  for (const [k, v] of Object.entries(body)) {
    const p = of.properties?.[k]
    if (!p) return `no ${k}`
    if (p.enum && !p.enum.includes(v)) return `${k} cannot be ${v}`
    if (p.type && ![p.type].flat().includes(Array.isArray(v) ? 'array' : typeof v)) return `${k} is no ${p.type}`
  }
}

const tip = (branch) => {
  try {
    return say('rev-parse', '--verify', '-q', `refs/heads/${branch}`)
  } catch {
    return null
  }
}
const pulls = []
let [writes, tired, dropped, renamed, refusal, asked, slow] = [true, false, null, false, null, [], 0]
const pull = (p) => ({ number: p.number, html_url: `https://github.example/acme/site/pull/${p.number}`, state: p.state, merged: p.merged, merged_at: p.merged ? '2026-12-26T00:00:00Z' : null, title: p.title, body: p.body, head: { ref: p.head, sha: tip(p.head) ?? p.sha }, base: { ref: p.base }, mergeable: slow-- > 0 ? null : merges(p) !== null })
/** The tree of the two together, or null. */
function merges(p) {
  try {
    return say('merge-tree', '--write-tree', tip(p.base), tip(p.head)).split('\n')[0]
  } catch {
    return null
  }
}
// `--force-remove` asks for a folder of files, that a bare repository has not.
const drop = (file, index) => git(['update-index', '--index-info'], `0 ${'0'.repeat(40)}\t${file}\n`, index)
function write(branch, files, message) {
  const parent = tip(branch)
  const index = { GIT_INDEX_FILE: `${repo}/pretend-index` }
  git(['read-tree', parent], undefined, index)
  for (const [n, t] of Object.entries(files)) {
    if (t === null) drop(n, index)
    else git(['update-index', '--add', '--cacheinfo', `100644,${git(['hash-object', '-w', '--stdin'], t).toString().trim()},${n}`], undefined, index)
  }
  const tree = git(['write-tree'], undefined, index).toString().trim()
  say('update-ref', `refs/heads/${branch}`, say('commit-tree', tree, '-p', parent, '-m', message))
}
const pretend = {
  /** Someone else commits. */
  commit: (b) => write(b.branch, b.files, 'Theirs'),
  rights: (b) => void (writes = b.writes),
  tired: (b) => void (tired = b.tired),
  /** The connection goes: at the nth writing from now, before it is done or after. */
  cut: (b) => void (dropped = { at: b.at, after: b.after }),
  rename: () => void (renamed = true),
  refuse: (b) => void (refusal = b.why),
  slow: (b) => void (slow = b.times),
  close: (b) => void (pulls.find((p) => p.number === b.number).state = 'closed'),
  merge: (b) => void accept(pulls.find((p) => p.number === b.number), b.how),
  state: () => ({ branches: say('for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n'), pulls: pulls.map(pull), asked }),
  file: (b) => {
    try {
      return { text: git(['show', `${b.branch}:${b.file}`]).toString() }
    } catch {
      return { text: null }
    }
  },
  log: (b) => ({ log: say('log', '--format=%s|%p', b.branch).split('\n'), changed: say('diff', '--name-only', `${b.from}...${b.branch}`).split('\n').filter(Boolean) }),
  fsck: () => ({ said: say('fsck', '--full', '--strict') }),
}
function accept(p, how) {
  const tree = merges(p)
  const parents = how === 'squash' ? ['-p', tip(p.base)] : ['-p', tip(p.base), '-p', tip(p.head)]
  p.sha = tip(p.head)
  say('update-ref', `refs/heads/${p.base}`, say('commit-tree', tree, ...parents, '-m', p.title))
  Object.assign(p, { state: 'closed', merged: true })
}
const no = (status, message, errors) => ({ status, body: { message, errors, documentation_url: 'https://docs.github.com/rest', status: String(status) } })
const mode = (m) => ['100644', '100755', '040000', '160000', '120000'].includes(m)
const here = { full_name: 'acme/site', description: 'A site', private: true, default_branch: 'main', pushed_at: '2026-12-26T00:00:00Z', archived: false, allow_merge_commit: false, allow_squash_merge: true, allow_rebase_merge: false }

function answer(method, path, query, body, accepts) {
  const at = path.replace(/^\/repos\/acme\/site/, '')
  const m = (re) => at.match(re)
  let x
  if (path === '/user/installations') return { body: { total_count: 1, installations: [{ id: 7 }] } }
  if (path === '/user/installations/7/repositories') return { body: { total_count: 1, repositories: [{ ...here, permissions: { push: writes } }] } }
  if (!path.startsWith('/repos/acme/site')) return no(404, 'Not Found')
  if (method !== 'GET' && !writes) return no(at.startsWith('/git') ? 404 : 403, 'Resource not accessible by integration')
  if (at === '') return { body: { ...here, permissions: { push: writes } } }
  if (at === '/branches') return { body: say('for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n').map((name) => ({ name, commit: { sha: tip(name) } })) }
  if (method === 'GET') {
    if ((x = m(/^\/git\/ref\/heads\/(.+)$/))) return tip(x[1]) ? { body: { ref: `refs/heads/${x[1]}`, object: { type: 'commit', sha: tip(x[1]) } } } : no(404, 'Not Found')
    if ((x = m(/^\/git\/commits\/([0-9a-f]{40})$/))) return { body: { sha: x[1], tree: { sha: say('rev-parse', `${x[1]}^{tree}`) } } }
    if ((x = m(/^\/git\/trees\/([0-9a-f]{40})$/))) {
      const tree = git(['ls-tree', '-r', '-t', '-z', x[1]]).toString().split('\0').filter(Boolean).map((l) => l.match(/^(\d+) (\w+) (\w+)\t([^]*)$/)).map(([, mode, type, sha, path]) => ({ path, mode, type, sha }))
      return { body: { sha: x[1], tree, truncated: false } }
    }
    if ((x = m(/^\/git\/blobs\/([0-9a-f]{40})$/))) return accepts.includes('raw') ? { bytes: git(['cat-file', 'blob', x[1]]) } : no(415, 'Only raw here')
    if ((x = m(/^\/zipball\/([0-9a-f]{40})$/))) return { status: 302, to: `http://127.0.0.1:${server.address().port}/zip/${x[1]}?token=t` }
    if (at === '/pulls') return { body: pulls.filter((p) => (query.get('state') === 'all' || p.state === (query.get('state') ?? 'open')) && (!query.get('head') || query.get('head') === `acme:${p.head}`)).map(pull) }
    if ((x = m(/^\/pulls\/(\d+)$/))) return { body: pull(pulls.find((p) => p.number === +x[1])) }
  }
  if (method === 'POST') {
    if (at === '/git/blobs') return { status: 201, body: { sha: git(['hash-object', '-w', '--stdin'], Buffer.from(body.content, body.encoding === 'base64' ? 'base64' : 'utf8')).toString().trim() } }
    if (at === '/git/trees') {
      const index = { GIT_INDEX_FILE: `${repo}/tree-index` }
      git(['read-tree', body.base_tree], undefined, index)
      for (const e of body.tree) {
        if (!mode(e.mode) || e.type !== 'blob') return no(422, 'tree.mode is invalid')
        if (e.sha === null) {
          if (!git(['ls-files', e.path], undefined, index).toString()) return no(422, 'GitRPC::BadObjectState')
          drop(e.path, index)
        } else git(['update-index', '--add', '--cacheinfo', `${e.mode},${e.sha},${e.path}`], undefined, index)
      }
      return { status: 201, body: { sha: git(['write-tree'], undefined, index).toString().trim() } }
    }
    if (at === '/git/commits') return { status: 201, body: { sha: say('commit-tree', body.tree, ...(body.parents ?? []).flatMap((p) => ['-p', p]), '-m', body.message) } }
    if (at === '/git/refs') {
      const b = body.ref.replace(/^refs\/heads\//, '')
      if (tip(b)) return no(422, 'Reference already exists')
      say('update-ref', body.ref, body.sha)
      return { status: 201, body: { ref: body.ref, object: { sha: body.sha } } }
    }
    if (at === '/pulls') {
      if (!tip(body.head)) return no(422, 'Validation Failed', [{ resource: 'PullRequest', field: 'head', code: 'invalid' }])
      if (pulls.some((p) => p.head === body.head && p.state === 'open')) return no(422, 'Validation Failed', [{ message: `A pull request already exists for acme:${body.head}.` }])
      if (tip(body.head) === tip(body.base)) return no(422, 'Validation Failed', [{ message: `No commits between ${body.base} and ${body.head}` }])
      pulls.push({ number: pulls.length + 1, state: 'open', merged: false, title: body.title, body: body.body, head: body.head, base: body.base })
      return { status: 201, body: pull(pulls.at(-1)) }
    }
  }
  if ((x = m(/^\/git\/refs\/heads\/(.+)$/))) {
    if (!tip(x[1])) return no(422, 'Reference does not exist')
    if (method === 'DELETE') {
      for (const p of pulls.filter((p) => p.head === x[1])) {
        p.sha = tip(x[1])
        p.state = 'closed'
      }
      say('update-ref', '-d', `refs/heads/${x[1]}`)
      return { status: 204 }
    }
    if (!body.force && say('merge-base', tip(x[1]), body.sha) !== tip(x[1])) return no(422, 'Update is not a fast forward')
    say('update-ref', `refs/heads/${x[1]}`, body.sha)
    return { body: { object: { sha: body.sha } } }
  }
  if ((x = m(/^\/pulls\/(\d+)$/)) && method === 'PATCH') {
    const p = pulls.find((p) => p.number === +x[1])
    Object.assign(p, body)
    return { body: pull(p) }
  }
  if ((x = m(/^\/pulls\/(\d+)\/merge$/)) && method === 'PUT') {
    const p = pulls.find((p) => p.number === +x[1])
    if (refusal) return no(405, refusal)
    if (body.merge_method !== 'squash') return no(405, 'Merge commits are not allowed on this repository.')
    if (body.sha !== tip(p.head)) return no(409, 'Head branch was modified. Review and try the merge again.')
    if (p.state !== 'open' || merges(p) === null) return no(405, 'Pull Request is not mergeable')
    accept(p, 'squash')
    return { body: { merged: true } }
  }
  return no(404, 'Not Found')
}

const codes = { asked: 0 }
/** The sign-in with a code. */
function login(path, form) {
  if (form.get('client_id') !== 'Iv1.pretend') return { status: 404, body: { error: 'Not Found' } }
  if (path === '/login/device/code') return { body: { device_code: 'd', user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 0 } }
  if (form.has('client_secret') || form.has('resource')) return { body: { error: 'incorrect_client_credentials' } }
  if (form.get('grant_type') === 'refresh_token') return { body: form.get('refresh_token') === 'r1' ? { access_token: 'token', refresh_token: 'r2', expires_in: 28800 } : { error: 'bad_refresh_token' } }
  codes.asked++
  if (codes.asked < 3) return { body: { error: 'authorization_pending' } }
  return { body: { access_token: 'early', refresh_token: 'r1', expires_in: 1, token_type: 'bearer' } }
}

const server = createServer(async (q, a) => {
  const chunks = []
  for await (const c of q) chunks.push(c)
  const text = Buffer.concat(chunks).toString()
  const url = new URL(q.url, 'http://x')
  let r
  try {
    const path = decodeURIComponent(url.pathname)
    if (path.startsWith('/pretend/')) r = { body: pretend[path.slice(9)](text ? JSON.parse(text) : {}) ?? {} }
    else if (path.startsWith('/login/')) r = login(path, new URLSearchParams(text))
    else if (path.startsWith('/zip/')) {
      // Whoever holds the address has it: the key has no business there.
      if (q.headers.authorization) r = no(400, 'A key was sent')
      else r = { bytes: git(['archive', '--format=zip', '--prefix=acme-site-0123456/', path.slice(5)]) }
    } else {
      const body = text ? JSON.parse(text) : undefined
      asked.push(`${q.method} ${path}`)
      const bad = wrong(q.method, path.replace('/repositories/42', '/repos/acme/site'), url.searchParams, body)
      const cut = q.method !== 'GET' && dropped && --dropped.at === 0 && dropped
      if (cut) dropped = null
      if (cut && !cut.after) return q.socket.destroy()
      if (q.headers.authorization !== 'Bearer token') r = no(401, 'Bad credentials')
      else if (renamed && path.startsWith('/repos/')) r = { status: q.method === 'GET' ? 301 : 307, to: `http://${q.headers.host}${q.url.replace('/repos/acme/site', '/repositories/42')}` }
      else if (bad) r = no(400, bad)
      else if (tired) r = { ...no(403, 'API rate limit exceeded'), head: { 'x-ratelimit-remaining': '0' } }
      else r = answer(q.method, path.replace('/repositories/42', '/repos/acme/site'), url.searchParams, body, q.headers.accept)
      if (cut) return q.socket.destroy()
    }
  } catch (e) {
    console.error(e)
    r = no(500, String(e))
  }
  a.writeHead(r.status ?? 200, { 'content-type': r.bytes ? 'application/octet-stream' : 'application/json', ...r.head, ...(r.to ? { location: r.to } : {}) })
  a.end(r.bytes ?? (r.status === 204 || r.to ? undefined : JSON.stringify(r.body)))
})
server.listen(0, '127.0.0.1', () => console.log(server.address().port))
