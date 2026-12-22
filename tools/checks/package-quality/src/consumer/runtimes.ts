import path from 'node:path'

import {
  importSpecifiers,
  run,
  type PackageManifest,
  type Run
} from '@kalka/package-artifacts-tools'

import { runAll } from '../programs.ts'
import { USES } from './uses.ts'

export const RUNTIMES = ['node', 'bun'] as const
export type Runtime = (typeof RUNTIMES)[number]

const TIMEOUT_MS = 30_000

/** Importing it starts a server that waits on its input. */
const STARTS_ON_IMPORT = '@kalka/mcp/stdio'

/** The programs that the packages install. */
const PROGRAMS = ['kalka', 'kalka-mcp', 'kalka-mcp-http']

function evaluation(runtime: Runtime, code: string): string[] {
  const asModule = runtime === 'node' ? ['--input-type=module'] : []
  return [runtime, ...asModule, '--eval', code]
}

/** Runs `code` as a module of the project in `cwd`. */
export async function evaluate(runtime: Runtime, code: string, cwd: string): Promise<void> {
  await run(evaluation(runtime, code), { cwd, timeoutMs: TIMEOUT_MS })
}

/** One program per runtime and module, so that no import can rely on another one. */
export function importPrograms(manifests: PackageManifest[]): string[][] {
  const specifiers = manifests
    .flatMap(importSpecifiers)
    .filter((specifier) => specifier !== STARTS_ON_IMPORT)
    .sort()
  return RUNTIMES.flatMap((runtime) =>
    specifiers.map((specifier) => evaluation(runtime, `await import('${specifier}')`))
  )
}

export async function checkImports(manifests: PackageManifest[], project: string): Promise<void> {
  await runAll(importPrograms(manifests), { cwd: project, limit: 4, timeoutMs: TIMEOUT_MS })
}

export async function checkUses(project: string): Promise<void> {
  await runAll(
    RUNTIMES.flatMap((runtime) => USES.map((code) => evaluation(runtime, code))),
    { cwd: project, limit: 4, timeoutMs: TIMEOUT_MS }
  )
}

export async function checkPrograms(project: string, execute: Run = run): Promise<void> {
  for (const runtime of RUNTIMES) {
    for (const program of PROGRAMS) {
      const file = path.join(project, 'node_modules/.bin', program)
      await execute([runtime, file, '--help'], { cwd: project, timeoutMs: TIMEOUT_MS })
    }
  }
}
