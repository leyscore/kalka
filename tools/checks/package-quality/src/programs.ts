import { compact } from 'es-toolkit'

import {
  CommandError,
  run,
  settleAll,
  type Output,
  type RunOptions
} from '@kalka/package-artifacts-tools'

/** Runs a program and, when it fails, shows what it printed. */
async function runShowingOutput(argv: string[], options: RunOptions): Promise<Output> {
  try {
    return await run(argv, options)
  } catch (error) {
    if (!(error instanceof CommandError)) throw error
    const { stderr, stdout } = error.output
    throw new Error(compact([error.message, stdout, stderr]).join('\n'), { cause: error })
  }
}

/** Runs independent programs, `limit` at a time, and reports every failure at the end. */
export async function runAll(
  programs: string[][],
  { limit, ...options }: RunOptions & { limit: number }
): Promise<void> {
  await settleAll(programs, (argv) => runShowingOutput(argv, options), {
    limit,
    separator: '\n\n'
  })
}
