/**
 * Measures how much of Kalka is still line-for-line OpenPencil.
 *
 * A line counts when, with its whitespace collapsed, it is at least `MIN_LINE_LENGTH` characters
 * long; it is inherited when the same normalized line appears anywhere in OpenPencil's source at
 * the fork commit. Matching against the whole upstream tree, not the same path, keeps moved and
 * renamed files counted. Test files are measured apart from product code.
 */

/** Shorter lines (`}`, `return x`, `</div>`) are too common to say where code came from. */
export const MIN_LINE_LENGTH = 12

const SOURCE_EXTENSION = /\.(?:[cm]?[jt]sx?|vue|css|rs)$/
const TEST_PATH = /(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\.[^/]+$/
/** A file at least this inherited counts as untouched in the per-folder file tally. */
export const UNTOUCHED_SHARE = 0.9

export type LineKind = 'code' | 'tests'

export interface SourceFile {
  path: string
  source: string
}

export interface LineCount {
  lines: number
  inherited: number
}

export interface GroupReport {
  group: string
  code: LineCount
  tests: LineCount
  /** Product code files, and how many of them are at least `UNTOUCHED_SHARE` inherited. */
  files: number
  untouchedFiles: number
}

export interface HeritageReport {
  upstream: string
  code: LineCount
  tests: LineCount
  groups: GroupReport[]
}

export function isSourcePath(path: string): boolean {
  return SOURCE_EXTENSION.test(path) && !path.split('/').includes('node_modules')
}

export function lineKind(path: string): LineKind {
  return TEST_PATH.test(path) ? 'tests' : 'code'
}

/** The folder a file is reported under: a package, an app layer, or a top-level folder. */
export function groupOf(path: string): string {
  const [first, second] = path.split('/')
  if (second === undefined) return '(root)'
  if (first === 'packages') return `packages/${second}`
  if (first === 'src' && ['app', 'components', 'views'].includes(second)) return `src/${second}`
  return first ?? '(root)'
}

/** The lines of `text` long enough to compare, each with its whitespace runs collapsed. */
export function significantLines(text: string): string[] {
  const lines: string[] = []
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (line.length >= MIN_LINE_LENGTH) lines.push(line)
  }
  return lines
}

export function upstreamLines(files: Iterable<SourceFile>): Set<string> {
  const lines = new Set<string>()
  for (const file of files) {
    if (!isSourcePath(file.path)) continue
    for (const line of significantLines(file.source)) lines.add(line)
  }
  return lines
}

const emptyCount = (): LineCount => ({ lines: 0, inherited: 0 })

export function measureHeritage(
  files: Iterable<SourceFile>,
  upstream: ReadonlySet<string>,
  upstreamName: string
): HeritageReport {
  const report: HeritageReport = {
    upstream: upstreamName,
    code: emptyCount(),
    tests: emptyCount(),
    groups: []
  }
  const groups = new Map<string, GroupReport>()
  for (const file of files) {
    if (!isSourcePath(file.path)) continue
    const lines = significantLines(file.source)
    if (lines.length === 0) continue
    const inherited = lines.filter((line) => upstream.has(line)).length
    const kind = lineKind(file.path)
    const name = groupOf(file.path)
    let group = groups.get(name)
    if (!group) {
      group = { group: name, code: emptyCount(), tests: emptyCount(), files: 0, untouchedFiles: 0 }
      groups.set(name, group)
    }
    for (const count of [report[kind], group[kind]]) {
      count.lines += lines.length
      count.inherited += inherited
    }
    if (kind === 'code') {
      group.files += 1
      if (inherited >= lines.length * UNTOUCHED_SHARE) group.untouchedFiles += 1
    }
  }
  report.groups = [...groups.values()].sort(
    (a, b) => b.code.inherited + b.tests.inherited - (a.code.inherited + a.tests.inherited)
  )
  return report
}

export function share(count: LineCount): number {
  return count.lines === 0 ? 0 : count.inherited / count.lines
}

/**
 * Why `head` inherits more than `base`, or nothing when it does not. A kind regresses only when
 * both its inherited line count and its share rise: deleting rewritten code raises the share
 * without copying anything, and new code that happens to repeat a common upstream line raises the
 * count while the share falls.
 */
export function regressions(base: HeritageReport, head: HeritageReport): string[] {
  const errors: string[] = []
  for (const kind of ['code', 'tests'] as const) {
    const before = base[kind]
    const after = head[kind]
    if (after.inherited > before.inherited && share(after) > share(before)) {
      errors.push(
        `${kind}: ${formatShare(before)} → ${formatShare(after)} inherited from OpenPencil ` +
          `(+${after.inherited - before.inherited} lines)`
      )
    }
  }
  return errors
}

export function formatShare(count: LineCount): string {
  return `${(share(count) * 100).toFixed(1)} %`
}
