/**
 * Measures how much of Kalka is still line-for-line OpenPencil.
 *
 * A line counts when, with its whitespace collapsed, it is at least `MIN_LINE_LENGTH` characters
 * long; it is inherited when the same normalized line appears anywhere in OpenPencil's source at
 * the fork commit. Matching against the whole upstream tree, not the same path, keeps moved and
 * renamed files counted. Test files are measured apart from product code.
 *
 * Common lines match by chance, so the lines that stand in a block copied from one upstream file
 * are counted too, beside the others. That count is shown; only the first one can fail a change.
 */
import { UpstreamBlocks, type CopiedBlock } from './blocks'
import { isSourcePath, significantLines, type SourceFile } from './lines'

const TEST_PATH = /(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\.[^/]+$/
/** A file at least this inherited counts as untouched in the per-folder file tally. */
export const UNTOUCHED_SHARE = 0.9

export type LineKind = 'code' | 'tests'

export interface LineCount {
  lines: number
  inherited: number
  /** Those of the lines that stand in a copied block, imports left out. */
  copied: number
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
  /** Every copied block, the longest first. */
  blocks: CopiedBlock[]
}

/** OpenPencil's source, as files are compared with it. */
export interface Upstream {
  commit: string
  lines: ReadonlySet<string>
  blocks: UpstreamBlocks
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

export function upstreamLines(files: Iterable<SourceFile>): Set<string> {
  const lines = new Set<string>()
  for (const file of files) {
    if (!isSourcePath(file.path)) continue
    for (const line of significantLines(file.source)) lines.add(line)
  }
  return lines
}

export function indexUpstream(files: readonly SourceFile[], commit: string): Upstream {
  return { commit, lines: upstreamLines(files), blocks: new UpstreamBlocks(files) }
}

const emptyCount = (): LineCount => ({ lines: 0, inherited: 0, copied: 0 })

export function measureHeritage(files: Iterable<SourceFile>, upstream: Upstream): HeritageReport {
  const report: HeritageReport = {
    upstream: upstream.commit,
    code: emptyCount(),
    tests: emptyCount(),
    groups: [],
    blocks: []
  }
  const groups = new Map<string, GroupReport>()
  for (const file of files) {
    if (!isSourcePath(file.path)) continue
    const lines = significantLines(file.source)
    if (lines.length === 0) continue
    const inherited = lines.filter((line) => upstream.lines.has(line)).length
    const blocks = upstream.blocks.find(file)
    const copied = blocks.reduce((total, block) => total + block.lines, 0)
    report.blocks.push(...blocks)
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
      count.copied += copied
    }
    if (kind === 'code') {
      group.files += 1
      if (inherited >= lines.length * UNTOUCHED_SHARE) group.untouchedFiles += 1
    }
  }
  report.blocks.sort((a, b) => b.lines - a.lines)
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

/** The share of lines that stand in a copied block. */
export function copiedShare(count: LineCount): number {
  return count.lines === 0 ? 0 : count.copied / count.lines
}

export function formatShare(count: LineCount): string {
  return formatPercent(share(count))
}

export function formatPercent(part: number): string {
  return `${(part * 100).toFixed(1)} %`
}
