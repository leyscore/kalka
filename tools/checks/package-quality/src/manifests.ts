import path from 'node:path'

import {
  assertSound,
  manifestProblems,
  publicPackages,
  readManifest
} from '@kalka/package-artifacts-tools'

/** Checks what the public packages declare, and that they all have the version of the repository. */
export async function checkManifests(root: string): Promise<void> {
  const packages = await publicPackages(root)
  if (packages.length === 0) throw new Error('<root>: workspaces no public packages discovered')

  const { version } = await readManifest(path.join(root, 'package.json'))
  assertSound(
    packages.flatMap(({ manifest }) => [
      ...manifestProblems(manifest),
      ...(manifest.version === version
        ? []
        : [
            {
              packageName: manifest.name,
              field: 'version',
              message: `${manifest.version} must match ${version}`
            }
          ])
    ])
  )
}
