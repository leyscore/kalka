import type { CopiedBlock } from './blocks'
import { copiedShare, formatPercent, share, type HeritageReport, type LineCount } from './measure'

const total = ({ code, tests }: HeritageReport): LineCount => ({
  lines: code.lines + tests.lines,
  inherited: code.inherited + tests.inherited,
  copied: code.copied + tests.copied
})

type Share = (count: LineCount) => number

/** A share, and how many points it moved from the base's. */
function percent(of: Share, count: LineCount, base?: LineCount, emphasis = ''): string {
  const now = `${emphasis}${formatPercent(of(count))}${emphasis}`
  if (!base) return now
  const points = (of(count) - of(base)) * 100
  if (Math.abs(points) < 0.05) return `${now} (=)`
  return `${now} (${points > 0 ? '+' : ''}${points.toFixed(1)})`
}

function cells(count: LineCount, base?: LineCount): string[] {
  if (count.lines === 0) return ['–', '–']
  return [
    `${percent(share, count, base)}, ${count.inherited}/${count.lines}`,
    `${percent(copiedShare, count, base)}, ${count.copied}`
  ]
}

const row = (columns: readonly string[]) => `| ${columns.join(' | ')} |`

function summary(name: string, count: LineCount, base?: LineCount): string {
  const identical = percent(share, count, base, '**')
  return `- ${name}: ${identical}, of which in copied blocks ${percent(copiedShare, count, base, '**')}`
}

function blockTable(blocks: readonly CopiedBlock[]): string[] {
  if (blocks.length === 0) return []
  const rows = blocks.map(({ path, line, lines, upstreamPath }) =>
    row([String(lines), `\`${path}:${line}\``, `\`${upstreamPath}\``])
  )
  return [
    '### Longest copied blocks',
    '',
    '| Lines | Here | OpenPencil |',
    '| --- | --- | --- |',
    ...rows,
    ''
  ]
}

/**
 * A Markdown summary for the job summary, with changes against `base` when given, and the
 * `blockCount` longest copied blocks.
 */
export function formatReport(head: HeritageReport, base?: HeritageReport, blockCount = 0): string {
  const baseGroups = new Map(base?.groups.map((group) => [group.group, group]))
  const rows = head.groups.map(({ group, code, tests, files, untouchedFiles }) => {
    const before = baseGroups.get(group)
    return row([
      `\`${group}\``,
      ...cells(code, before?.code),
      ...cells(tests, before?.tests),
      `${untouchedFiles}/${files}`
    ])
  })
  return [
    `## Code still identical to OpenPencil`,
    '',
    `Compared line by line with OpenPencil at \`${head.upstream.slice(0, 9)}\`. Goal: 0 %.`,
    'A copied block is at least 4 lines found in the same order in one file, one of them changed at most, imports left out.',
    '',
    summary('All', total(head), base && total(base)),
    summary('Product code', head.code, base?.code),
    summary('Tests', head.tests, base?.tests),
    '',
    '| Folder | Code | In blocks | Tests | In blocks | Files ≥ 90 % |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    ...blockTable(head.blocks.slice(0, blockCount))
  ].join('\n')
}
