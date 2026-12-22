#!/usr/bin/env bun
/**
 * Runs the unit tests of a group, or all of them:
 *
 *   bun tools/dev/unit-tests/src/run.ts [group] [--include-heavy | --heavy-only] [-- <bun test args>]
 *
 * Without a flag, the files that read large documents are left out, and so are the blocks that
 * tests keep for `BUN_HEAVY_TESTS`.
 */
import { processesOf, readRun } from './plan.ts'
import { unitTests } from './shards.ts'

const run = readRun(process.argv.slice(2))
const processes = processesOf(run, await unitTests(run.group))
if (processes.length === 0) console.log(`No unit tests to run in ${run.group}`)

const failures: string[] = []
for (const files of processes) {
  const tests = Bun.spawn([process.execPath, 'test', ...run.bunArgs, ...files], {
    env: { ...process.env, BUN_HEAVY_TESTS: String(run.runsHeavy) },
    stdio: ['inherit', 'inherit', 'inherit']
  })
  if ((await tests.exited) !== 0) failures.push(files.length > 1 ? 'light tests' : files[0])
}
if (failures.length > 0) {
  console.error(`\nFailed: ${failures.join(', ')}`)
  process.exitCode = 1
}
