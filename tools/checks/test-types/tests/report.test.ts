import { expect, test } from 'bun:test'

import { typeErrors } from '../src/report.ts'

const inSource = "src/main.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'."
const inTest = "tests/app/tabs.test.ts(1,1): error TS2304: Cannot find name 'tab'."
const inPackage = "packages/core/tests/a (b).test.ts(2,5): error TS1005: ';' expected."

test('sound tests have nothing to report, even when a source has an error', () => {
  expect(typeErrors({ exitCode: 0, output: '' })).toBeUndefined()
  expect(typeErrors({ exitCode: 2, output: `${inSource}\n  a detail\n` })).toBeUndefined()
})

test('errors in tests are listed and counted', () => {
  expect(typeErrors({ exitCode: 2, output: `${inSource}\n${inTest}\n` })).toBe(
    `${inTest}\n\nFound 1 type error in tests.`
  )
  expect(typeErrors({ exitCode: 2, output: `${inTest}\n${inPackage}` })).toContain(
    'Found 2 type errors in tests.'
  )
})

test.each([
  ["error TS5058: The specified path does not exist: 'x'.", 1],
  ['bunx: could not find tsgo', 127],
  ['', 139]
])('a compiler that could not check anything is a failure: %p', (output, exitCode) => {
  const report = typeErrors({ exitCode, output })
  expect(report).toStartWith(output || 'tsgo exited with 139')
  expect(report).toEndWith('The test type check could not run.')
})
