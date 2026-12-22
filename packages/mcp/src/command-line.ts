import { MCP_VERSION } from '#mcp/http'

/** Says why the program stops, and stops it. */
export function quit(reason: string): never {
  process.stderr.write(`${reason}\n`)
  process.exit(1)
}

/** What `read` gives; the program stops with the message of an error it throws. */
export function orQuit<Value>(read: () => Value): Value {
  try {
    return read()
  } catch (error) {
    return quit(`Error: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Answers `--version` and `--help` and stops there. */
export function answerFlags(help: string): void {
  const flags = new Set(process.argv.slice(2))
  const wantsHelp = flags.has('--help') || flags.has('-h')
  if (!wantsHelp && !flags.has('--version')) return
  process.stdout.write(flags.has('--version') ? `${MCP_VERSION}\n` : help)
  process.exit(0)
}

/** A setting that is a whole number from 0 to `max`, or `undefined` when it is not set. */
export function wholeNumberFromEnv(name: string, max: number): number | undefined {
  const given = process.env[name]
  const text = given?.trim()
  if (!text) return undefined
  // `Number` alone would take "0x50" and "7e3" too.
  const value = /^\d+$/.test(text) ? Number(text) : Number.NaN
  if (value <= max) return value
  throw new Error(`${name} must be an integer in 0–${max}, got "${given}"`)
}
