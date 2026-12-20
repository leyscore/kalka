import { strToU8, unzipSync, zipSync, type Zippable } from 'fflate'

/**
 * A document linked to a folder of a GitHub repository: the server commits the document's Kalka
 * folder there after Kalka saves it, and takes the folder back when someone pushes to it, so a
 * file edited in the browser lands in Git as a desktop folder does.
 *
 * Everything goes through GitHub's REST API with a token an administrator gives the server; no
 * Git runs here, so it works the same on Cloudflare and in Docker.
 */
export interface GitLink {
  documentId: string
  /** `owner/name`. */
  repo: string
  branch: string
  /** The Kalka folder inside the repository, without slashes around it; '' for its root. */
  path: string
  createdBy: string
  createdAt: number
  /** The commit the document last matched, pushed or pulled. */
  commit: string | null
  /** The folder's files at that commit (paths and blob hashes), to tell when Git changed them. */
  fingerprint: string | null
  syncedAt: number | null
  /** Why the last sync failed, until one works. */
  error: string | null
}

export interface GitAccess {
  api: string
  token: string
}

export type GitSyncStatus = 'pushed' | 'pulled' | 'unchanged' | 'conflict' | 'failed'

export interface GitSyncResult {
  status: GitSyncStatus
  commit: string | null
  /** For `pulled`: the folder as a `.kalka` archive, for the room to apply. */
  archive?: Uint8Array
  message?: string
}

export const DEFAULT_GITHUB_API = 'https://api.github.com'

const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/
const BRANCH = /^(?!\/)(?!.*\/\/)(?!.*\.\.)(?!.*\/$)[A-Za-z0-9._/-]{1,200}$/

/** A link's repository, branch and folder as typed, cleaned; or what is wrong with them. */
export function parseLinkTarget(input: { repo: string; branch: string; path: string }): { repo: string; branch: string; path: string } | string {
  const repo = input.repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '')
  if (!REPO.test(repo)) return 'Write the repository as owner/name.'
  const branch = input.branch.trim() || 'main'
  if (!BRANCH.test(branch)) return 'This branch name is not valid.'
  const path = input.path.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  const segments = path === '' ? [] : path.split('/')
  if (path.length > 300 || segments.some((segment) => segment === '' || segment === '.' || segment === '..' || segment.startsWith('.'))) {
    return 'This folder path is not valid.'
  }
  return { repo, branch, path }
}

/**
 * Paths Kalka writes in its folder. A file Git has under them that the document no longer has
 * is deleted on push; anything else in the folder (a README, `instructions/`, the site's own
 * code) is left alone.
 */
const OWNED_FILES = new Set(['project.json', 'styles.css'])
const OWNED_DIRS = ['pages/', 'design-system/', 'assets/images/', 'fonts/']

function owned(path: string): boolean {
  return OWNED_FILES.has(path) || OWNED_DIRS.some((dir) => path.startsWith(dir))
}

function hidden(path: string): boolean {
  return path.split('/').some((segment) => segment.startsWith('.'))
}

/** The files of a `.kalka` archive by path, relative to its project.json. */
export function archiveFiles(data: Uint8Array): Map<string, Uint8Array> {
  const entries = Object.entries(unzipSync(data)).filter(([path]) => !path.endsWith('/'))
  const project = entries.find(([path]) => path === 'project.json' || path.endsWith('/project.json'))
  if (!project) throw new Error('The saved file is not a Kalka folder.')
  const prefix = project[0].slice(0, -'project.json'.length)
  return new Map(
    entries
      .filter(([path]) => path.startsWith(prefix) && !hidden(path.slice(prefix.length)))
      .map(([path, bytes]) => [path.slice(prefix.length), bytes])
  )
}

const ENTRY_DATE = new Date(Date.UTC(2026, 0, 1))

function zipFiles(files: Map<string, Uint8Array>): Uint8Array {
  const entries: Zippable = {}
  for (const [path, bytes] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) entries[path] = [bytes, { mtime: ENTRY_DATE }]
  return zipSync(entries, { level: 6 })
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** The hash Git gives a file's content, so unchanged files are never sent again. */
export async function blobSha(bytes: Uint8Array): Promise<string> {
  const head = strToU8(`blob ${bytes.byteLength}\0`)
  const all = new Uint8Array(head.byteLength + bytes.byteLength)
  all.set(head)
  all.set(bytes, head.byteLength)
  return hex(await crypto.subtle.digest('SHA-1', all))
}

/** One hash for a folder's files, to tell whether Git changed any since the last sync. */
export async function fingerprint(files: Map<string, string>): Promise<string> {
  const lines = [...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, sha]) => `${sha} ${path}`)
  return hex(await crypto.subtle.digest('SHA-1', strToU8(lines.join('\n'))))
}

function base64(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text.replace(/\s/g, '')), (char) => char.charCodeAt(0))
}

/** UTF-8 text without NUL, which GitHub takes inline in a tree; anything else goes as a blob. */
function asText(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return null
  }
}

export class GitHubError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

interface TreeEntry {
  path: string
  mode: string
  type: 'blob' | 'tree' | 'commit'
  sha: string
}

/** GitHub's REST API for one repository. */
class Repository {
  constructor(
    private access: GitAccess,
    private repo: string
  ) {}

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${this.access.api.replace(/\/+$/, '')}/repos/${this.repo}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.access.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'kalka-server',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    if (!response.ok) {
      const detail = ((await response.json().catch(() => ({}))) as { message?: string }).message
      throw new GitHubError(response.status, gitHubMessage(response.status, this.repo, detail))
    }
    return (await response.json()) as T
  }

  async head(branch: string): Promise<{ commit: string; tree: string }> {
    const ref = await this.call<{ object: { sha: string } }>('GET', `/git/ref/heads/${encodeBranch(branch)}`)
    const commit = await this.call<{ tree: { sha: string } }>('GET', `/git/commits/${ref.object.sha}`)
    return { commit: ref.object.sha, tree: commit.tree.sha }
  }

  /** The files under `path` at this tree, by path relative to it, with their hashes and modes. */
  async files(tree: string, path: string): Promise<Map<string, TreeEntry>> {
    let sha: string | null = tree
    for (const segment of path === '' ? [] : path.split('/')) {
      const listing: { tree: TreeEntry[] } = await this.call('GET', `/git/trees/${sha}`)
      sha = listing.tree.find((entry) => entry.path === segment && entry.type === 'tree')?.sha ?? null
      if (!sha) return new Map()
    }
    const listing = await this.call<{ tree: TreeEntry[]; truncated: boolean }>('GET', `/git/trees/${sha}?recursive=1`)
    if (listing.truncated) throw new GitHubError(413, 'This folder has too many files for GitHub to list at once.')
    return new Map(listing.tree.filter((entry) => entry.type === 'blob' && !hidden(entry.path)).map((entry) => [entry.path, entry]))
  }

  async blob(sha: string): Promise<Uint8Array> {
    const blob = await this.call<{ content: string; encoding: string }>('GET', `/git/blobs/${sha}`)
    return blob.encoding === 'base64' ? fromBase64(blob.content) : strToU8(blob.content)
  }
}

function encodeBranch(branch: string): string {
  return branch.split('/').map(encodeURIComponent).join('/')
}

function gitHubMessage(status: number, repo: string, detail: string | undefined): string {
  if (status === 401) return 'GitHub refused the token. Check the GitHub token in the server settings.'
  if (status === 403) return `The GitHub token cannot write to ${repo}. ${detail ?? ''}`.trim()
  if (status === 404) return `GitHub has no ${repo} with this branch, or the token cannot see it.`
  return `GitHub answered ${status}${detail ? `: ${detail}` : ''}.`
}

async function hashes(files: Map<string, Uint8Array>): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const [path, bytes] of files) out.set(path, await blobSha(bytes))
  return out
}

function remoteHashes(files: Map<string, TreeEntry>): Map<string, string> {
  return new Map([...files].map(([path, entry]) => [path, entry.sha]))
}

/**
 * Commits the document's folder to the link's branch, on top of whatever else the branch has:
 * only files that differ are sent, files Kalka owns that the document dropped are deleted, the
 * rest of the repository is untouched. When Git changed the folder since the last sync, nothing
 * is pushed: those changes are pulled first, so a push never undoes someone's commit.
 */
export async function pushFolder(
  access: GitAccess,
  link: GitLink,
  archive: Uint8Array,
  message: string
): Promise<GitSyncResult & { fingerprint: string | null }> {
  const repository = new Repository(access, link.repo)
  const local = archiveFiles(archive)
  const localHashes = await hashes(local)
  for (let attempt = 0; ; attempt++) {
    const head = await repository.head(link.branch)
    const remote = await repository.files(head.tree, link.path)
    const remoteFingerprint = await fingerprint(remoteHashes(remote))
    // A Kalka folder the server has not seen as it is now: someone changed it in Git.
    if (remote.has('project.json') && remoteFingerprint !== link.fingerprint) {
      return {
        status: 'conflict',
        commit: link.commit,
        fingerprint: link.fingerprint,
        message: 'GitHub has changes to this folder that Kalka has not taken yet. Pull them first.'
      }
    }
    const tree: { path: string; mode: string; type: 'blob'; sha?: string | null; content?: string }[] = []
    const prefix = link.path === '' ? '' : `${link.path}/`
    for (const [path, bytes] of local) {
      const sha = localHashes.get(path) as string
      if (remote.get(path)?.sha === sha) continue
      const text = asText(bytes)
      if (text !== null) tree.push({ path: prefix + path, mode: '100644', type: 'blob', content: text })
      else {
        const blob = await repository.call<{ sha: string }>('POST', '/git/blobs', { content: base64(bytes), encoding: 'base64' })
        tree.push({ path: prefix + path, mode: '100644', type: 'blob', sha: blob.sha })
      }
    }
    const after = new Map(remoteHashes(remote))
    for (const [path, entry] of remote) {
      if (local.has(path) || !owned(path)) continue
      tree.push({ path: prefix + path, mode: entry.mode, type: 'blob', sha: null })
      after.delete(path)
    }
    for (const [path, sha] of localHashes) after.set(path, sha)
    const afterFingerprint = await fingerprint(after)
    if (tree.length === 0) return { status: 'unchanged', commit: head.commit, fingerprint: afterFingerprint }
    const newTree = await repository.call<{ sha: string }>('POST', '/git/trees', { base_tree: head.tree, tree })
    const commit = await repository.call<{ sha: string }>('POST', '/git/commits', { message, tree: newTree.sha, parents: [head.commit] })
    try {
      await repository.call('PATCH', `/git/refs/heads/${encodeBranch(link.branch)}`, { sha: commit.sha, force: false })
    } catch (error) {
      // Someone pushed in between: try once more on top of their commit.
      if (error instanceof GitHubError && error.status === 422 && attempt === 0) continue
      throw error
    }
    return { status: 'pushed', commit: commit.sha, fingerprint: afterFingerprint }
  }
}

/**
 * The folder as the link's branch has it, as a `.kalka` archive to apply, when it changed since
 * the last sync and differs from the document's saved file; `unchanged` otherwise.
 */
export async function pullFolder(
  access: GitAccess,
  link: GitLink,
  current: Uint8Array | null,
  maxBytes: number
): Promise<GitSyncResult & { fingerprint: string | null }> {
  const repository = new Repository(access, link.repo)
  const head = await repository.head(link.branch)
  const remote = await repository.files(head.tree, link.path)
  if (!remote.has('project.json')) {
    return {
      status: 'failed',
      commit: head.commit,
      fingerprint: null,
      message: `${link.path === '' ? 'The repository' : link.path} has no Kalka folder (project.json) on ${link.branch}.`
    }
  }
  const remoteFingerprint = await fingerprint(remoteHashes(remote))
  const local = current ? archiveFiles(current) : new Map<string, Uint8Array>()
  const localHashes = await hashes(local)
  const same = [...remote].every(([path, entry]) => localHashes.get(path) === entry.sha) &&
    [...local.keys()].every((path) => remote.has(path) || !owned(path))
  if (same || remoteFingerprint === link.fingerprint) {
    return { status: 'unchanged', commit: head.commit, fingerprint: remoteFingerprint }
  }
  const files = new Map<string, Uint8Array>()
  let size = 0
  for (const [path, entry] of remote) {
    const bytes = localHashes.get(path) === entry.sha ? (local.get(path) as Uint8Array) : await repository.blob(entry.sha)
    size += bytes.byteLength
    if (size > maxBytes) throw new GitHubError(413, 'This folder is too large for the server.')
    files.set(path, bytes)
  }
  return { status: 'pulled', commit: head.commit, fingerprint: remoteFingerprint, archive: zipFiles(files) }
}

/** Checks GitHub's `X-Hub-Signature-256` for a webhook's body. */
export async function validWebhook(secret: string, body: ArrayBuffer, signature: string | null): Promise<boolean> {
  if (!signature?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', strToU8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  const expected = signature.slice('sha256='.length)
  if (!/^[0-9a-f]{64}$/.test(expected)) return false
  const bytes = Uint8Array.from(expected.match(/../g) as string[], (pair) => parseInt(pair, 16))
  return crypto.subtle.verify('HMAC', key, bytes, body)
}

export const GIT_LINK_SCHEMA = `
CREATE TABLE IF NOT EXISTS git_links (
  document_id TEXT PRIMARY KEY,
  repo TEXT NOT NULL,
  branch TEXT NOT NULL,
  path TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  commit_sha TEXT,
  fingerprint TEXT,
  synced_at INTEGER,
  error TEXT
);
CREATE INDEX IF NOT EXISTS git_links_repo ON git_links (repo COLLATE NOCASE, branch);
`

export interface GitLinkRow {
  document_id: string
  repo: string
  branch: string
  path: string
  created_by: string
  created_at: number
  commit_sha: string | null
  fingerprint: string | null
  synced_at: number | null
  error: string | null
}

export function toGitLink(row: GitLinkRow): GitLink {
  return {
    documentId: row.document_id,
    repo: row.repo,
    branch: row.branch,
    path: row.path,
    createdBy: row.created_by,
    createdAt: row.created_at,
    commit: row.commit_sha,
    fingerprint: row.fingerprint,
    syncedAt: row.synced_at,
    error: row.error
  }
}

/** The token and API address in force, or null when no token is set. */
export function gitAccess(env: Record<string, unknown>): GitAccess | null {
  const read = (key: string) => {
    const value = env[key]
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
  }
  const token = read('KALKA_GITHUB_TOKEN')
  return token ? { token, api: read('KALKA_GITHUB_API') ?? DEFAULT_GITHUB_API } : null
}
