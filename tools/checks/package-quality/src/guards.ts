import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { difference } from 'es-toolkit'

import { CommandError } from '@kalka/package-artifacts-tools'
import { inScratchFolder, type Files } from '@kalka/package-artifacts-tools/scratch'
import { readTarball, tarballProblems } from '@kalka/package-artifacts-tools/tarball'

import { installArchives } from './consumer/install.ts'
import { evaluate, RUNTIMES, type Runtime } from './consumer/runtimes.ts'

/** A package that ships too little, or just enough, and what must notice it. */
export interface Guard {
  about: string
  /** What the manifest lists under `files`; npm decides what that ships. */
  files: string[]
  /** The file that the manifest gives to Bun. */
  bunEntry: string
  /** What inspecting the archive must report. */
  problems: string[]
  /** What Bun must print when it cannot import the package. Node always can. */
  bunFailure?: RegExp
}

/** What happened to the package of a guard; a runtime that imports it has no failure. */
export interface Observation {
  problems: string[]
  failures: Partial<Record<Runtime, string>>
}

const NAME = '@fixture/resolution'
const SOURCE = './src/index.ts'
const BUILT = './dist/index.js'

export const guards: Guard[] = [
  {
    about: 'a package whose entrypoints are built',
    files: ['dist'],
    bunEntry: BUILT,
    problems: []
  },
  {
    about: 'a package that ships its whole source for Bun',
    files: ['dist', 'src'],
    bunEntry: SOURCE,
    problems: []
  },
  {
    about: 'a package that ships only the first source file',
    files: ['dist', 'src/index.ts'],
    bunEntry: SOURCE,
    problems: [],
    bunFailure: /Cannot find module '#fixture\/value'/
  },
  {
    about: 'a package that promises source it does not ship',
    files: ['dist'],
    bunEntry: SOURCE,
    problems: [`exports["."].bun target is missing (${SOURCE})`],
    bunFailure: /Cannot find module '@fixture\/resolution'/
  }
]

function packageOf({ bunEntry, files }: Guard): Files {
  return {
    'dist/index.js': 'export const ready = true',
    'dist/index.d.ts': 'export declare const ready: true',
    'src/index.ts': "export { ready } from '#fixture/value'",
    'src/value.ts': 'export const ready = true',
    'package.json': {
      name: NAME,
      version: '1.0.0',
      type: 'module',
      files,
      imports: { '#fixture/*': './src/*.ts' },
      exports: { '.': { types: './dist/index.d.ts', bun: bunEntry, default: BUILT } }
    }
  }
}

const firstLine = (output: string) => output.trim().split('\n', 1)[0]

/** How what happened differs from what the guard requires. */
export function guardErrors(guard: Guard, { failures, problems }: Observation): string[] {
  const errors = [
    ...difference(guard.problems, problems).map((it) => `the inspection missed "${it}"`),
    ...difference(problems, guard.problems).map((it) => `the inspection reported "${it}"`)
  ]
  for (const runtime of RUNTIMES) {
    const expected = runtime === 'bun' ? guard.bunFailure : undefined
    const failure = failures[runtime]
    if (expected && failure === undefined) errors.push(`${runtime} imported it`)
    else if (failure !== undefined && !expected?.test(failure))
      errors.push(`${runtime} failed with: ${firstLine(failure)}`)
  }
  return errors.map((error) => `${guard.about}: ${error}`)
}

async function importFailure(runtime: Runtime, project: string): Promise<string | undefined> {
  const code = `if (!(await import('${NAME}')).ready) throw new Error('fixture export missing')`
  try {
    await evaluate(runtime, code, project)
    return undefined
  } catch (error) {
    // A runtime that hangs or does not start says nothing about the package.
    if (!(error instanceof CommandError) || error.timedOut) throw error
    return error.output.stderr.trim() || error.message
  }
}

async function observe(
  guard: Guard,
  pack: (folder: string, destination: string) => Promise<string>
): Promise<Observation> {
  return inScratchFolder(packageOf(guard), async (folder) => {
    const project = path.join(folder, 'project')
    await mkdir(project)
    const archive = await pack(folder, project)
    await installArchives(project, [archive])
    return {
      problems: tarballProblems(await readTarball(archive)).map(
        ({ field, message }) => `${field} ${message}`
      ),
      failures: {
        node: await importFailure('node', project),
        bun: await importFailure('bun', project)
      }
    }
  })
}

/** Proves that the packaging checks catch broken packages, before they vouch for real ones. */
export async function checkGuards(
  pack: (folder: string, destination: string) => Promise<string>
): Promise<void> {
  const errors: string[] = []
  for (const guard of guards) errors.push(...guardErrors(guard, await observe(guard, pack)))
  if (errors.length > 0) throw new Error(errors.join('\n'))
}
