import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'
import { readSoundTarballs } from '@kalka/package-artifacts-tools/tarball'

import { timed } from '../timing.ts'
import { installArchives } from './install.ts'
import { checkImports, checkPrograms, checkUses } from './runtimes.ts'
import { checkTypes } from './types.ts'

/** Installs these archives, untouched, in a new project and uses everything they offer. */
export async function verifyArchives(root: string, archives: string[]): Promise<void> {
  if (archives.length === 0) throw new Error('There is no package archive to verify')
  const manifests = (await readSoundTarballs(archives)).map(({ manifest }) => manifest)
  await inScratchFolder({}, async (project) => {
    await timed('consumer install', () => installArchives(project, archives))
    await timed('public imports', () => checkImports(manifests, project))
    await timed('runtime scenarios', () => checkUses(project))
    await timed('consumer types', () => checkTypes(root, project))
    await timed('package binaries', () => checkPrograms(project))
  })
}
