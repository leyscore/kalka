import path from 'node:path'
import { parseArgs } from 'node:util'

import * as v from 'valibot'

import { MODES } from './replay.ts'
import { SCENARIOS } from './scenario.ts'

const CLI = 'bun tools/dev/navigation-benchmark/src/cli.ts'

export const USAGE = `Usage:
  ${CLI} run --url URL --gesture FILE [--output DIR]
      [--mode ${MODES.join('|')}] [--scenario ${SCENARIOS.join('|')}] [--document FILE]
      [--mutate-node ID --mutate-opacity N [--replay-after-mutation]]
      [--no-trace] [--cpu-profile] [--software-gpu]
  ${CLI} compare --baseline METRICS --candidate METRICS [--output FILE]`

const absolute = v.pipe(
  v.string(),
  v.transform((file) => path.resolve(file))
)
const FLAGS = new Set(['replay-after-mutation', 'no-trace', 'cpu-profile', 'software-gpu'])
const flag = v.optional(v.boolean(), false)

const RunSchema = v.pipe(
  v.object({
    url: v.pipe(v.string(), v.url()),
    gesture: absolute,
    output: v.optional(absolute, 'artifacts/navigation-benchmark'),
    mode: v.optional(v.picklist(MODES), 'cdp'),
    scenario: v.optional(v.picklist(SCENARIOS), 'light'),
    document: v.optional(absolute),
    'mutate-node': v.optional(v.string()),
    'mutate-opacity': v.optional(v.pipe(v.string(), v.nonEmpty(), v.toNumber(), v.finite())),
    'replay-after-mutation': flag,
    'no-trace': flag,
    'cpu-profile': flag,
    'software-gpu': flag
  }),
  v.check(
    ({ document, scenario }) => (document !== undefined) === (scenario === 'current-document'),
    '--document and --scenario current-document go together'
  ),
  v.check(
    (options) =>
      (options['mutate-node'] === undefined) === (options['mutate-opacity'] === undefined),
    '--mutate-node and --mutate-opacity go together'
  )
)

const CompareSchema = v.object({
  baseline: absolute,
  candidate: absolute,
  output: v.optional(absolute)
})

export type RunOptions = v.InferOutput<typeof RunSchema>

/** Reads the options that a schema names, and refuses any other. */
function read<Schema extends typeof CompareSchema | typeof RunSchema>(
  schema: Schema,
  argv: string[],
  names: string[]
): v.InferOutput<Schema> {
  const options = names.map((name) => [
    name,
    { type: FLAGS.has(name) ? ('boolean' as const) : ('string' as const) }
  ])
  const { values } = parseArgs({ args: argv, options: Object.fromEntries(options) })
  const result = v.safeParse(schema, values)
  if (result.success) return result.output
  const problems = result.issues.map((issue) => {
    const option = v.getDotPath(issue)
    return option ? `--${option}: ${issue.message}` : issue.message
  })
  throw new Error(problems.join('\n'))
}

export const readRunOptions = (argv: string[]) =>
  read(RunSchema, argv, Object.keys(RunSchema.pipe[0].entries))
export const readCompareOptions = (argv: string[]) =>
  read(CompareSchema, argv, Object.keys(CompareSchema.entries))
