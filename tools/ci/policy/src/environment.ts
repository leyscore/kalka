import { execFileSync } from 'node:child_process'

/** Reads variables that the workflow must set. */
export function required<Name extends string>(...names: Name[]): Record<Name, string> {
  const missing = names.filter((name) => !process.env[name])
  if (missing.length > 0) throw new Error(`The workflow did not set ${missing.join(', ')}`)
  const values = names.map((name) => [name, process.env[name] ?? ''])
  return Object.fromEntries(values)
}

export function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
}

/** The files of the commit that CI checked out, as one hash. */
export function checkedOutTree(): string {
  return git('rev-parse', 'HEAD^{tree}').trim()
}
