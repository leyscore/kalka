import * as v from 'valibot'

import { STAGES, type Stage } from './profile'

const MsByStage = v.object(
  Object.fromEntries(STAGES.map((stage) => [stage, v.number()])) as Record<
    Stage,
    v.NumberSchema<undefined>
  >
)

const DocumentResultSchema = v.object({
  name: v.string(),
  layers: v.number(),
  open: v.optional(
    v.object({
      medianMs: v.number(),
      minMs: v.number(),
      runsMs: v.array(v.number()),
      heapMiB: v.number(),
      heapKiBPerLayer: v.number()
    })
  ),
  stages: v.optional(
    v.object({
      totalMs: v.number(),
      stages: MsByStage,
      files: v.array(v.object({ stage: v.picklist(STAGES), file: v.string(), ms: v.number() }))
    })
  ),
  kalka: v.optional(
    v.object({
      writeMedianMs: v.number(),
      readMedianMs: v.number(),
      folderMiB: v.number(),
      files: v.number()
    })
  )
})
export type DocumentResult = v.InferOutput<typeof DocumentResultSchema>

export const BenchReportSchema = v.object({
  format: v.literal('kalka-engine-bench/1'),
  label: v.string(),
  commit: v.nullable(v.string()),
  createdAt: v.string(),
  machine: v.object({
    cpu: v.string(),
    cores: v.number(),
    memoryGiB: v.number(),
    os: v.string(),
    bun: v.string()
  }),
  runs: v.number(),
  documents: v.array(DocumentResultSchema)
})
export type BenchReport = v.InferOutput<typeof BenchReportSchema>

/** Reads a saved `report.json`, as `--baseline` takes it. */
export function parseReport(text: string): BenchReport {
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), BenchReportSchema), text)
  if (!parsed.success) throw new Error(`Not an engine bench report: ${v.summarize(parsed.issues)}`)
  return parsed.output
}

/** A figure the comparison follows, read from one document's result; lower is better for all. */
interface Metric {
  label: string
  unit: 'ms' | 'KiB' | 'MiB'
  read: (result: DocumentResult) => number | undefined
}

export const METRICS: readonly Metric[] = [
  { label: 'Open (median)', unit: 'ms', read: (result) => result.open?.medianMs },
  { label: 'Open (best)', unit: 'ms', read: (result) => result.open?.minMs },
  { label: 'Heap per layer', unit: 'KiB', read: (result) => result.open?.heapKiBPerLayer },
  { label: 'Heap after open', unit: 'MiB', read: (result) => result.open?.heapMiB },
  ...STAGES.map((stage): Metric => ({
    label: `Stage: ${stage}`,
    unit: 'ms',
    read: (result) => result.stages?.stages[stage]
  })),
  { label: '.kalka write', unit: 'ms', read: (result) => result.kalka?.writeMedianMs },
  { label: '.kalka read', unit: 'ms', read: (result) => result.kalka?.readMedianMs },
  { label: '.kalka size', unit: 'MiB', read: (result) => result.kalka?.folderMiB }
]

function formatValue(value: number, unit: Metric['unit']): string {
  if (unit === 'ms')
    return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`
  return `${value.toFixed(1)} ${unit}`
}

/** Relative change from `before` to `after`, signed, as the tables print it. */
export function formatDelta(before: number, after: number): string {
  if (before === 0) return after === 0 ? '0 %' : 'new'
  const change = ((after - before) / before) * 100
  const sign = change > 0 ? '+' : ''
  return `${sign}${change.toFixed(1)} %`
}

/** One table per document: every metric, and against `baseline` when one is given. */
function documentTable(result: DocumentResult, baseline: DocumentResult | undefined): string[] {
  const header = baseline
    ? [
        `| ${result.name} | ${baseline.layers} layers before | ${result.layers} layers | Change |`,
        '| --- | ---: | ---: | ---: |'
      ]
    : [`| ${result.name} | ${result.layers} layers |`, '| --- | ---: |']
  const rows = METRICS.flatMap((metric) => {
    const value = metric.read(result)
    if (value === undefined) return []
    const before = baseline && metric.read(baseline)
    if (baseline)
      return before === undefined
        ? [`| ${metric.label} | | ${formatValue(value, metric.unit)} | |`]
        : [
            `| ${metric.label} | ${formatValue(before, metric.unit)} | ${formatValue(value, metric.unit)} | ${formatDelta(before, value)} |`
          ]
    return [`| ${metric.label} | ${formatValue(value, metric.unit)} |`]
  })
  return [...header, ...rows]
}

function hotFiles(result: DocumentResult): string[] {
  if (!result.stages?.files.length) return []
  return [
    '',
    `Busiest files while opening ${result.name} (profiled run):`,
    '',
    '| Stage | File | Time |',
    '| --- | --- | ---: |',
    ...result.stages.files.map(
      (file) => `| ${file.stage} | \`${file.file}\` | ${formatValue(file.ms, 'ms')} |`
    )
  ]
}

/** The Markdown summary: what was measured where, then a table per document. */
export function renderMarkdown(report: BenchReport, baseline?: BenchReport): string {
  const machine = report.machine
  const lines = [
    `# Engine bench: ${report.label}`,
    '',
    `Commit ${report.commit ?? 'unknown'}, ${report.runs} cold run(s) per figure, Bun ${machine.bun} on ${machine.cpu} (${machine.cores} cores, ${machine.memoryGiB} GiB, ${machine.os}).`
  ]
  if (baseline)
    lines.push(
      `Compared with ${baseline.label} (commit ${baseline.commit ?? 'unknown'}, ${baseline.createdAt}).`
    )
  lines.push(
    '',
    'Stages come from one profiled open: each sample counts for the package whose code asked for it.'
  )
  if (baseline)
    lines.push(
      'Two runs of the same commit differ by up to 10 to 20 % on a shared machine: trust a change larger than that, or repeat with more runs.'
    )
  for (const result of report.documents) {
    const before = baseline?.documents.find((entry) => entry.name === result.name)
    lines.push('', ...documentTable(result, before), ...hotFiles(result))
  }
  return `${lines.join('\n')}\n`
}
