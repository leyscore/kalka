/**
 * Engine bench: opens `.fig` documents headless in fresh Bun processes and measures what the
 * rewrite changes: open time, where it goes (zip, zstd, Kiwi, conversion, graph), heap per
 * layer, and writing and reading the Kalka folder. Writes `report.json` and `report.md`, and
 * compares with another checkout (`--base`) or a saved report (`--baseline`).
 * `packages/docs/development/engine-bench.md` explains every figure.
 */
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { cpus, platform, release, tmpdir, totalmem } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import * as v from 'valibot'

import { median, round, toMiB } from '@kalka/app-benchmark-tools/stats'
import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools/workspace'

import {
  ensureGenerated,
  figDocument,
  GENERATED,
  isGeneratedName,
  type BenchDocument
} from './documents'
import { attributeProfile, CpuProfileSchema } from './profile'
import { parseReport, renderMarkdown, type BenchReport, type DocumentResult } from './report'

const PARTS = ['open', 'stages', 'kalka'] as const
type Part = (typeof PARTS)[number]

const { values } = parseArgs({
  options: {
    doc: { type: 'string' },
    fig: { type: 'string', multiple: true },
    runs: { type: 'string', default: '3' },
    only: { type: 'string' },
    output: { type: 'string' },
    base: { type: 'string' },
    baseline: { type: 'string' },
    label: { type: 'string' },
    help: { type: 'boolean', default: false }
  }
})

if (values.help) {
  console.log(`Usage: bun run bench:engine [options]
  --doc LIST       generated documents, comma-separated: ${Object.keys(GENERATED).join(', ')}
                   (default: all; "none" for only --fig files)
  --fig PATH       a real .fig to measure too; repeat for several
  --runs N         cold runs per figure (default 3)
  --only LIST      comma-separated parts: ${PARTS.join(', ')} (default: all)
  --output DIR     where reports and generated documents go (default: .cache/engine-bench)
  --base DIR       another checkout (built with bun install and build:packages) to measure
                   the same way first, such as a worktree of main; the report compares with it
  --baseline FILE  a report.json saved earlier to compare with instead
  --label TEXT     name of this run in the report (default: the current branch)`)
  process.exit(0)
}

const root = await resolveWorkspaceRoot(process.cwd())
const output = resolve(values.output ?? join(root, '.cache', 'engine-bench'))
const runs = Math.max(1, Number(values.runs))
const parts = new Set<Part>(
  values.only
    ? values.only.split(',').map((name) => {
        const part = PARTS.find((candidate) => candidate === name)
        if (!part) throw new Error(`Unknown part ${name}`)
        return part
      })
    : PARTS
)

async function benchDocuments(): Promise<BenchDocument[]> {
  const names = values.doc === 'none' ? [] : (values.doc?.split(',') ?? Object.keys(GENERATED))
  const documents: BenchDocument[] = []
  for (const name of names) {
    if (!isGeneratedName(name)) throw new Error(`Unknown generated document ${name}`)
    documents.push(await ensureGenerated(join(output, 'documents'), name))
  }
  return [...documents, ...(values.fig ?? []).map((path) => figDocument(resolve(path)))]
}

const OpenRunSchema = v.object({ openMs: v.number(), heapBytes: v.number(), layers: v.number() })
const KalkaRunSchema = v.object({
  writeMs: v.number(),
  readMs: v.number(),
  folderBytes: v.number(),
  files: v.number(),
  layers: v.number(),
  readLayers: v.number()
})

/** Runs the worker once in `checkout` and validates the JSON line it prints. */
async function runWorker<T>(
  checkout: string,
  worker: string,
  args: string[],
  schema: v.GenericSchema<unknown, T>,
  bunFlags: string[] = []
): Promise<T> {
  const child = Bun.spawn(['bun', ...bunFlags, worker, ...args], {
    cwd: checkout,
    stdout: 'pipe',
    stderr: 'inherit'
  })
  const [text, code] = await Promise.all([new Response(child.stdout).text(), child.exited])
  if (code !== 0) throw new Error(`Worker ${args.join(' ')} exited with ${code}`)
  const line = text.trim().split('\n').at(-1) ?? ''
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), schema), line)
  if (!parsed.success) throw new Error(`Worker printed ${line}: ${v.summarize(parsed.issues)}`)
  return parsed.output
}

async function profileOpen(checkout: string, worker: string, document: BenchDocument) {
  const dir = await mkdtemp(join(tmpdir(), 'engine-bench-'))
  try {
    await runWorker(checkout, worker, ['open', document.path], OpenRunSchema, [
      '--cpu-prof',
      `--cpu-prof-dir=${dir}`
    ])
    const file = (await readdir(dir)).find((name) => name.endsWith('.cpuprofile'))
    if (!file) throw new Error('Bun wrote no CPU profile')
    const text = await readFile(join(dir, file), 'utf8')
    const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), CpuProfileSchema), text)
    if (!parsed.success) throw new Error(`Unreadable CPU profile: ${v.summarize(parsed.issues)}`)
    return attributeProfile(parsed.output)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const roundMs = (value: number | null) => round(value, 0) ?? 0

async function measureDocument(
  checkout: string,
  worker: string,
  document: BenchDocument
): Promise<DocumentResult> {
  const result: DocumentResult = { name: document.name, layers: 0 }
  const say = (what: string) => console.error(`  ${document.name}: ${what}`)
  if (parts.has('open')) {
    const opens = []
    for (let run = 0; run < runs; run++) {
      opens.push(await runWorker(checkout, worker, ['open', document.path], OpenRunSchema))
      say(`open ${run + 1}/${runs} ${Math.round(opens.at(-1)?.openMs ?? 0)} ms`)
    }
    const heap = median(opens.map((run) => run.heapBytes)) ?? 0
    result.layers = opens[0]?.layers ?? 0
    result.open = {
      medianMs: roundMs(median(opens.map((run) => run.openMs))),
      minMs: roundMs(Math.min(...opens.map((run) => run.openMs))),
      runsMs: opens.map((run) => roundMs(run.openMs)),
      heapMiB: toMiB(heap),
      heapKiBPerLayer: round(heap / 1024 / Math.max(1, result.layers), 2) ?? 0
    }
  }
  if (parts.has('stages')) {
    const breakdown = await profileOpen(checkout, worker, document)
    say(`profiled open ${Math.round(breakdown.totalMs)} ms`)
    result.stages = {
      totalMs: roundMs(breakdown.totalMs),
      stages: Object.fromEntries(
        Object.entries(breakdown.stages).map(([stage, ms]) => [stage, roundMs(ms)])
      ) as typeof breakdown.stages,
      files: breakdown.files.map((file) => ({ ...file, ms: roundMs(file.ms) }))
    }
  }
  if (parts.has('kalka')) {
    const saves = []
    for (let run = 0; run < runs; run++) {
      const save = await runWorker(checkout, worker, ['kalka', document.path], KalkaRunSchema)
      if (save.readLayers !== save.layers)
        throw new Error(
          `${document.name}: the folder read back ${save.readLayers} of ${save.layers} layers`
        )
      saves.push(save)
      say(
        `.kalka ${run + 1}/${runs} write ${Math.round(save.writeMs)} ms, read ${Math.round(save.readMs)} ms`
      )
    }
    result.layers ||= saves[0]?.layers ?? 0
    result.kalka = {
      writeMedianMs: roundMs(median(saves.map((save) => save.writeMs))),
      readMedianMs: roundMs(median(saves.map((save) => save.readMs))),
      folderMiB: toMiB(saves[0]?.folderBytes ?? 0),
      files: saves[0]?.files ?? 0
    }
  }
  return result
}

/** The checkout's branch, or null when it has none, as a detached worktree of `main`. */
function branchOf(checkout: string): string | null {
  const branch = git(checkout, ['rev-parse', '--abbrev-ref', 'HEAD'])
  return branch === 'HEAD' ? null : branch
}

function git(checkout: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, { cwd: checkout, encoding: 'utf8' }).trim() || null
  } catch {
    return null
  }
}

async function measureCheckout(
  checkout: string,
  worker: string,
  label: string,
  documents: BenchDocument[]
): Promise<BenchReport> {
  console.error(`Measuring ${label} (${checkout})`)
  const results = []
  for (const document of documents) results.push(await measureDocument(checkout, worker, document))
  const [cpu] = cpus()
  return {
    format: 'kalka-engine-bench/1',
    label,
    commit: git(checkout, ['rev-parse', '--short=10', 'HEAD']),
    createdAt: new Date().toISOString(),
    machine: {
      cpu: cpu ? cpu.model.trim() : 'unknown',
      cores: cpus().length,
      memoryGiB: Math.round(totalmem() / 1024 ** 3),
      os: `${platform()} ${release()}`,
      bun: Bun.version
    },
    runs,
    documents: results
  }
}

const documents = await benchDocuments()
if (documents.length === 0) throw new Error('Nothing to measure: pass --doc or --fig')
const ownWorker = join(import.meta.dirname, 'worker.ts')

let baseline: BenchReport | undefined
if (values.base) {
  // The base checkout may predate this tool, so it runs this worker from its own tree, where
  // the worker's imports resolve to its packages.
  const base = resolve(values.base)
  const baseWorker = join(base, 'scratch', 'engine-bench', 'worker.ts')
  await mkdir(join(base, 'scratch', 'engine-bench'), { recursive: true })
  await copyFile(ownWorker, baseWorker)
  const label = branchOf(base) ?? 'base'
  baseline = await measureCheckout(base, baseWorker, label, documents)
} else if (values.baseline) {
  baseline = parseReport(await readFile(resolve(values.baseline), 'utf8'))
}

const label = values.label ?? branchOf(root) ?? 'current'
const report = await measureCheckout(root, ownWorker, label, documents)
const markdown = renderMarkdown(report, baseline)
await mkdir(output, { recursive: true })
await writeFile(join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
if (values.base && baseline)
  await writeFile(join(output, 'base-report.json'), `${JSON.stringify(baseline, null, 2)}\n`)
await writeFile(join(output, 'report.md'), markdown)
console.log(markdown)
console.error(`Reports in ${output}`)
