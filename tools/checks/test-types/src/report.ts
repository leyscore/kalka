import { compact } from 'es-toolkit'

/** How a compiler ended, with everything it printed. */
export interface Compilation {
  exitCode: number
  output: string
}

const ERROR = /^(?:(?<file>\S.*?)\(\d+,\d+\): )?.*error TS\d*/

/** A program that borrows sources, with the files that are its own. */
export interface Program {
  name: string
  config: string
  own: RegExp
}

export const PROGRAMS = {
  tests: {
    name: 'tests',
    config: 'tsconfig.tests.json',
    own: /^(?:tests|packages\/[^/]+\/tests)\//
  },
  tools: { name: 'tools', config: 'tools/tsconfig.json', own: /^tools\// }
} satisfies Record<string, Program>

/**
 * What the type check of a program has to say: nothing when its files are sound. Errors in the
 * sources it imports are left out, as the check runs with Bun's globals instead of the browser's:
 * `typecheck` judges them with the right ones.
 */
export function typeErrors(
  { exitCode, output }: Compilation,
  { name, own }: Program
): string | undefined {
  const errors = output.split('\n').flatMap((line) => {
    const match = ERROR.exec(line)
    return match ? [{ line, file: match.groups?.file }] : []
  })

  // An error without a file is about the compiler or its configuration: nothing was checked.
  const broken = errors.filter(({ file }) => file === undefined).map(({ line }) => line)
  if (broken.length > 0 || (errors.length === 0 && exitCode !== 0)) {
    const reason = broken.join('\n') || output.trim() || `tsgo exited with ${exitCode}`
    return `${reason}\n\nThe type check of the ${name} could not run.`
  }

  const found = compact(errors.map(({ file = '', line }) => own.test(file) && line))
  if (found.length === 0) return undefined
  const count = found.length === 1 ? '1 type error' : `${found.length} type errors`
  return `${found.join('\n')}\n\nFound ${count} in the ${name}.`
}
