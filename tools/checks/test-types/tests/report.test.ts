import { expect, test } from 'bun:test'

import { PROGRAMS, typeErrors } from '../src/report.ts'

const { tests, tools } = PROGRAMS
const inSource = "src/main.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'."
const inTest = "tests/app/tabs.test.ts(1,1): error TS2304: Cannot find name 'tab'."
const inPackage = "packages/core/tests/a (b).test.ts(2,5): error TS1005: ';' expected."

test('sound tests have nothing to report, even when a source has an error', () => {
  expect(typeErrors({ exitCode: 0, output: '' }, tests)).toBeUndefined()
  expect(typeErrors({ exitCode: 2, output: `${inSource}\n  a detail\n` }, tests)).toBeUndefined()
})

test('errors in tests are listed and counted', () => {
  expect(typeErrors({ exitCode: 2, output: `${inSource}\n${inTest}\n` }, tests)).toBe(
    `${inTest}\n\nFound 1 type error in the tests.`
  )
  expect(typeErrors({ exitCode: 2, output: `${inTest}\n${inPackage}` }, tests)).toContain(
    'Found 2 type errors in the tests.'
  )
})

test('the tools answer for their own files only', () => {
  const inTool = "tools/ci/policy/src/jobs.ts(4,2): error TS2304: Cannot find name 'job'."
  expect(typeErrors({ exitCode: 2, output: `${inSource}\n${inTest}` }, tools)).toBeUndefined()
  expect(typeErrors({ exitCode: 2, output: `${inSource}\n${inTool}` }, tools)).toBe(
    `${inTool}\n\nFound 1 type error in the tools.`
  )
})

test.each([
  ["error TS5058: The specified path does not exist: 'x'.", 1],
  ['bunx: could not find tsgo', 127],
  ['', 139]
])('a compiler that could not check anything is a failure: %p', (output, exitCode) => {
  const report = typeErrors({ exitCode, output }, tests)
  expect(report).toStartWith(output || 'tsgo exited with 139')
  expect(report).toEndWith('The type check of the tests could not run.')
})
