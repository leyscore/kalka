import { availableParallelism } from 'node:os'

import { publicPackages } from '@kalka/package-artifacts-tools'

import { runAll } from './programs.ts'

async function onEachPackage(
  root: string,
  program: (directory: string) => string[]
): Promise<void> {
  const packages = await publicPackages(root)
  await runAll(
    packages.map(({ directory }) => program(directory)),
    { cwd: root, limit: availableParallelism() }
  )
}

/** Publint finds entrypoints that some runtime or bundler cannot load. */
export async function checkEntrypoints(root: string): Promise<void> {
  await onEachPackage(root, (directory) => ['bun', 'publint', directory, '--strict'])
}

/** "Are the types wrong?" finds declarations that TypeScript resolves to something else. */
export async function checkTypeResolution(root: string): Promise<void> {
  await onEachPackage(root, (directory) => [
    'bun',
    'attw',
    '--pack',
    directory,
    '--profile',
    'esm-only',
    '--format',
    'ascii'
  ])
}
