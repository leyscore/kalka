#!/usr/bin/env bun
/**
 * Refuses new tests in `tests/engine`, and a list of its tests that is out of date.
 *
 *   bun tools/checks/test-homes/src/index.ts          # check
 *   bun tools/checks/test-homes/src/index.ts --write  # list the tests that are there now
 */
import path from 'node:path'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

import { formatList, homeErrors, LIST, parseList, sharedTests } from './homes.ts'

const root = await resolveWorkspaceRoot(process.cwd())
const list = Bun.file(path.join(root, LIST))
const tests = await sharedTests(root)

if (Bun.argv.includes('--write')) {
  await list.write(formatList(tests))
  console.log(`Wrote ${tests.length} tests/engine files to ${LIST}.`)
} else {
  const errors = homeErrors(tests, parseList(await list.text()))
  if (errors.length > 0) {
    console.error(['Test placement check failed:', ...errors].join('\n- '))
    process.exit(1)
  }
  console.log(`Test placement check passed; ${tests.length} tests/engine files remain to migrate.`)
}
