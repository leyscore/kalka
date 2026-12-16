/**
 * Sending a handoff as a pull request: a branch of its own, and the address where the host
 * opens a pull request from it. Hosts differ in that address; one Kalka does not know gets none,
 * and the branch is still pushed.
 */

/** `handoff-2026-12-16`, unique among `existing` with a number after it. */
export function handoffBranchName(date: Date, existing: readonly string[]): string {
  const day = date.toISOString().slice(0, 10)
  const base = `handoff-${day}`
  let name = base
  for (let n = 2; existing.includes(name); n++) name = `${base}-${n}`
  return name
}

/** `git@github.com:acme/app.git` or `https://github.com/acme/app` as host and repository path. */
function parseRemote(remote: string): { host: string; path: string } | null {
  const trimmed = remote.trim()
  const scp = /^[\w.-]+@([\w.-]+):(.+?)(?:\.git)?\/?$/.exec(trimmed)
  if (scp?.[1] && scp[2]) return { host: scp[1].toLowerCase(), path: scp[2] }
  try {
    const url = new URL(trimmed)
    if (!['https:', 'http:', 'ssh:'].includes(url.protocol)) return null
    const path = url.pathname
      .replace(/^\/+/, '')
      .replace(/\.git$/, '')
      .replace(/\/+$/, '')
    return path ? { host: url.hostname.toLowerCase(), path } : null
  } catch {
    return null
  }
}

/** Where the host opens a pull request from `branch`; null for a host Kalka does not know. */
export function pullRequestURL(remote: string, branch: string): string | null {
  const parsed = parseRemote(remote)
  if (!parsed) return null
  const branchPart = encodeURIComponent(branch)
  if (parsed.host === 'github.com')
    return `https://github.com/${parsed.path}/compare/${branchPart}?expand=1`
  if (parsed.host === 'gitlab.com' || parsed.host.startsWith('gitlab.'))
    return `https://${parsed.host}/${parsed.path}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${branchPart}`
  if (parsed.host === 'bitbucket.org')
    return `https://bitbucket.org/${parsed.path}/pull-requests/new?source=${branchPart}`
  return null
}

export interface DiffPreview {
  /** Files the branch adds or changes. */
  files: number
  /** Lines of text in them that are new. */
  added: number
  /** Lines of text they no longer have. */
  removed: number
}

function linesOf(text: string): string[] {
  return text.length === 0 ? [] : text.replace(/\n$/, '').split('\n')
}

/**
 * What a handoff changes, before it is sent: each file against what is on disk, counting lines
 * as a diff would roughly (lines only one side has); a picture or font counts as a file.
 */
export function diffPreview(
  files: readonly { path: string; content: string | Uint8Array }[],
  before: ReadonlyMap<string, string | Uint8Array>
): DiffPreview {
  const preview: DiffPreview = { files: 0, added: 0, removed: 0 }
  for (const file of files) {
    const old = before.get(file.path)
    if (typeof file.content !== 'string') {
      const same =
        old instanceof Uint8Array &&
        old.length === file.content.length &&
        old.every((byte, at) => byte === (file.content as Uint8Array)[at])
      if (!same) preview.files += 1
      continue
    }
    if (old === file.content) continue
    preview.files += 1
    const next = linesOf(file.content)
    const previous = typeof old === 'string' ? linesOf(old) : []
    const counts = new Map<string, number>()
    for (const line of previous) counts.set(line, (counts.get(line) ?? 0) + 1)
    for (const line of next) {
      const left = counts.get(line) ?? 0
      if (left > 0) counts.set(line, left - 1)
      else preview.added += 1
    }
    for (const left of counts.values()) preview.removed += left
  }
  return preview
}
