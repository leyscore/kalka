import { formatShare, share, type HeritageReport, type LineCount } from './measure'

const total = (report: HeritageReport): LineCount => ({
  lines: report.code.lines + report.tests.lines,
  inherited: report.code.inherited + report.tests.inherited
})

function delta(head: LineCount, base: LineCount | undefined): string {
  if (!base) return ''
  const points = (share(head) - share(base)) * 100
  if (Math.abs(points) < 0.05) return ' (=)'
  return ` (${points > 0 ? '+' : ''}${points.toFixed(1)})`
}

const cell = (count: LineCount, base?: LineCount): string =>
  count.lines === 0
    ? '–'
    : `${formatShare(count)}${delta(count, base)}, ${count.inherited}/${count.lines}`

/** A Markdown summary for the job summary, with changes against `base` when given. */
export function formatReport(head: HeritageReport, base?: HeritageReport): string {
  const baseGroups = new Map(base?.groups.map((group) => [group.group, group]))
  const rows = head.groups.map((group) => {
    const before = baseGroups.get(group.group)
    return `| \`${group.group}\` | ${cell(group.code, before?.code)} | ${cell(group.tests, before?.tests)} | ${group.untouchedFiles}/${group.files} |`
  })
  return [
    `## Code still identical to OpenPencil`,
    '',
    `Compared line by line with OpenPencil at \`${head.upstream.slice(0, 9)}\`. Goal: 0 %.`,
    '',
    `- All: **${formatShare(total(head))}**${delta(total(head), base && total(base))}`,
    `- Product code: **${formatShare(head.code)}**${delta(head.code, base?.code)}`,
    `- Tests: **${formatShare(head.tests)}**${delta(head.tests, base?.tests)}`,
    '',
    '| Folder | Code | Tests | Files ≥ 90 % |',
    '| --- | --- | --- | --- |',
    ...rows,
    ''
  ].join('\n')
}
