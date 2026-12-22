import { isEqual, mapValues } from 'es-toolkit'

import type { PackageManifest } from '@kalka/package-artifacts-tools'

import { RELEASE_POLICY } from './policy.ts'

const RESOLUTION = ['exports', 'imports', 'main', 'types', 'bin'] as const
const POLICY_FIELDS = ['access', 'provenance', 'registry'] as const

function refuseOverrides(manifest: PackageManifest): void {
  const { name, publishConfig = {} } = manifest
  for (const field of POLICY_FIELDS) {
    if (field in publishConfig && publishConfig[field] !== RELEASE_POLICY[field])
      throw new Error(
        `${name}: publishConfig.${field} conflicts with the public npm release policy`
      )
  }
  for (const field of RESOLUTION) {
    if (field in publishConfig && !isEqual(publishConfig[field], manifest[field]))
      throw new Error(`${name}: publishConfig must not rewrite ${field}`)
  }
}

/**
 * The manifest that consumers get. It resolves imports exactly as the one in the repository, so
 * that what was tested is what is published; only `workspace:` ranges become real versions.
 */
export function publishedManifest(manifest: PackageManifest, release: string): PackageManifest {
  refuseOverrides(manifest)
  const { publishConfig, ...kept } = manifest
  const published: PackageManifest = { ...kept, ...publishConfig }
  delete published.access
  delete published.devDependencies
  delete published.provenance
  delete published.registry
  delete published.scripts
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies'] as const) {
    const dependencies = published[field]
    if (!dependencies) continue
    published[field] = mapValues(dependencies, (range) =>
      range.startsWith('workspace:') ? `^${release}` : range
    )
  }
  return published
}
