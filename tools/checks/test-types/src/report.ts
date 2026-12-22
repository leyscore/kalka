import { compact } from 'es-toolkit'

/** How a compiler ended, with everything it printed. */
export interface Compilation {
  exitCode: number
  output: string
}

const ERROR = /^(?:(?<file>\S.*?)\(\d+,\d+\): )?.*error TS\d*/
const IN_TESTS = /^(?:tests|packages\/[^/]+\/tests)\//

/**
 * What the type check of the tests has to say: nothing when they are sound. Errors in the sources
 * are left out, as the check runs with Bun's globals instead of the browser's: `typecheck` judges
 * them with the right ones.
 */
export function typeErrors({ exitCode, output }: Compilation): string | undefined {
  const errors = output.split('\n').flatMap((line) => {
    const match = ERROR.exec(line)
    return match ? [{ line, file: match.groups?.file }] : []
  })

  // An error without a file is about the compiler or its configuration: nothing was checked.
  const broken = errors.filter(({ file }) => file === undefined).map(({ line }) => line)
  if (broken.length > 0 || (errors.length === 0 && exitCode !== 0)) {
    const reason = broken.join('\n') || output.trim() || `tsgo exited with ${exitCode}`
    return `${reason}\n\nThe test type check could not run.`
  }

  const inTests = compact(errors.map(({ file = '', line }) => IN_TESTS.test(file) && line))
  if (inTests.length === 0) return undefined
  const count = inTests.length === 1 ? '1 type error' : `${inTests.length} type errors`
  return `${inTests.join('\n')}\n\nFound ${count} in tests.`
}
