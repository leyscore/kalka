#!/usr/bin/env bun
/** Type-checks the tests: the other programs only cover the sources, and Bun checks no types. */
import { $ } from 'bun'

import { typeErrors } from './report.ts'

const { exitCode, stderr, stdout } = await $`bunx tsgo --noEmit -p tsconfig.tests.json`
  .nothrow()
  .quiet()

const report = typeErrors({ exitCode, output: `${stdout}${stderr}` })
if (report !== undefined) {
  console.error(report)
  process.exit(1)
}
console.log('Test type check passed.')
