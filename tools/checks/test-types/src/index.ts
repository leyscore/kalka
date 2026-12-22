#!/usr/bin/env bun
/**
 * Type-checks the tests, or the tools when asked with `tools`: the other programs only cover the
 * sources, and Bun checks no types.
 */
import { $ } from 'bun'

import { PROGRAMS, typeErrors } from './report.ts'

const program = process.argv[2] === 'tools' ? PROGRAMS.tools : PROGRAMS.tests
const { exitCode, stderr, stdout } = await $`bunx tsgo --noEmit -p ${program.config}`
  .nothrow()
  .quiet()

const report = typeErrors({ exitCode, output: `${stdout}${stderr}` }, program)
if (report !== undefined) {
  console.error(report)
  process.exit(1)
}
console.log(`Type check of the ${program.name} passed.`)
