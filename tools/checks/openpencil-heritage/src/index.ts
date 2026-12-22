#!/usr/bin/env bun
/**
 * Reports the share of Kalka's source still identical to OpenPencil at the fork commit, by folder,
 * and fails when a change inherits more than its base.
 *
 *   bun tools/checks/openpencil-heritage/src/index.ts                  # working tree
 *   bun tools/checks/openpencil-heritage/src/index.ts --base origin/main
 *   bun tools/checks/openpencil-heritage/src/index.ts --ref HEAD --base <sha> --json report.json
 *   bun tools/checks/openpencil-heritage/src/index.ts --blocks 40      # list more copied blocks
 *
 * The Markdown table also goes to `$GITHUB_STEP_SUMMARY` when CI sets it.
 */
import { appendFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

import { indexUpstream, measureHeritage, regressions, type HeritageReport } from './measure'
import { formatReport } from './report'
import { readCommit, readWorkingTree } from './source'
import { ensureUpstream } from './upstream'

const { values } = parseArgs({
  options: {
    ref: { type: 'string' },
    base: { type: 'string' },
    json: { type: 'string' },
    blocks: { type: 'string', default: '10' }
  }
})

const repoRoot = await resolveWorkspaceRoot(process.cwd())
const upstreamCommit = await ensureUpstream(repoRoot)
const upstream = indexUpstream(await readCommit(repoRoot, upstreamCommit), upstreamCommit)

const measure = async (ref: string | undefined): Promise<HeritageReport> =>
  measureHeritage(ref ? await readCommit(repoRoot, ref) : await readWorkingTree(repoRoot), upstream)

const head = await measure(values.ref)
const base = values.base ? await measure(values.base) : undefined
const markdown = formatReport(head, base, Number(values.blocks))
console.log(markdown)
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown)
if (values.json) await writeFile(values.json, `${JSON.stringify({ head, base }, null, 2)}\n`)

const errors = base ? regressions(base, head) : []
if (errors.length > 0) {
  console.error('This change inherits more code from OpenPencil than its base:')
  for (const error of errors) console.error(`- ${error}`)
  process.exit(1)
}
