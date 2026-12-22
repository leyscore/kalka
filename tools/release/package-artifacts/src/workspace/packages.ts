import { readFile } from 'node:fs/promises'
import path from 'node:path'

import * as v from 'valibot'

import { parseManifest, type PackageManifest } from '../manifest/schema.ts'
import { workspaceFolders } from './folders.ts'

export interface WorkspacePackage {
  /** The folder of the package, relative to the repository. */
  directory: string
  manifest: PackageManifest
}

const privateManifest = v.pipe(v.string(), v.parseJson(), v.object({ private: v.literal(true) }))

/** The packages that Kalka publishes; private ones may leave out what a manifest needs. */
export async function publicPackages(root: string): Promise<WorkspacePackage[]> {
  const packages = await Promise.all(
    (await workspaceFolders(root)).map(async (directory) => {
      const file = path.join(root, directory, 'package.json')
      const source = await readFile(file, 'utf8')
      return v.is(privateManifest, source)
        ? []
        : [{ directory, manifest: parseManifest(source, file) }]
    })
  )
  return packages.flat()
}
