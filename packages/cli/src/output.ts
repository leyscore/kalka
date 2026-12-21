import { bold, fail, warn } from '#cli/format'

/**
 * What a command prints for people: one line, or blocks set apart by blank lines. A block that is
 * missing is left out.
 */
export type Report = string | Array<string | undefined>

export function print(report: Report): void {
  if (typeof report === 'string') console.log(report)
  else console.log(`\n${report.filter((block) => block !== undefined).join('\n\n')}\n`)
}

export function printJSON(value: unknown): void {
  console.log(JSON.stringify(value, null, 2))
}

/** The heading over a block. */
export function heading(text: string): string {
  return bold(`  ${text}`)
}

export function printError(error: unknown): void {
  console.error(fail(error instanceof Error ? error.message : String(error)))
}

/** What an export could not carry, on stderr so the written output stays clean. */
export function printWarnings(warnings: readonly string[] = []): void {
  for (const message of warnings) console.error(warn(message))
}

/** Ends the run with a message. */
export function stop(error: unknown, exitCode = 1): never {
  printError(error)
  process.exit(exitCode)
}

/** Runs `work`; a failure ends the run with its message alone, not a stack trace. */
export async function orStop<T>(work: () => T | Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    return stop(error)
  }
}
