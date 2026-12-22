import type { PackageManifest } from '../manifest/schema.ts'
import type { WorkspacePackage } from './packages.ts'

function dependencyNames(manifest: PackageManifest): string[] {
  return Object.keys({
    ...manifest.dependencies,
    ...manifest.peerDependencies,
    ...manifest.optionalDependencies
  })
}

/** Follows dependencies that wait for each other until one comes back. */
function describeCycle(waiting: Map<string, string[]>): string {
  const path: string[] = []
  let [name]: Array<string | undefined> = [...waiting.keys()]
  while (name !== undefined && !path.includes(name)) {
    path.push(name)
    name = waiting.get(name)?.find((dependency) => waiting.has(dependency))
  }
  return [...path.slice(path.indexOf(name ?? '')), name].join(' -> ')
}

/**
 * Splits packages into levels that only depend on the levels before them, so that the packages
 * of a level can build at the same time.
 */
export function dependencyLevels(packages: readonly WorkspacePackage[]): WorkspacePackage[][] {
  const waiting = new Map(
    packages.map(({ manifest }) => [manifest.name, dependencyNames(manifest)] as const)
  )
  const levels: WorkspacePackage[][] = []
  while (waiting.size > 0) {
    const level = packages.filter(({ manifest }) => {
      const dependencies = waiting.get(manifest.name)
      return dependencies && !dependencies.some((name) => waiting.has(name))
    })
    if (level.length === 0) throw new Error(`Workspace dependency cycle: ${describeCycle(waiting)}`)
    for (const { manifest } of level) waiting.delete(manifest.name)
    levels.push(level)
  }
  return levels
}

/** The packages with every one after those it depends on. */
export function inDependencyOrder(packages: readonly WorkspacePackage[]): WorkspacePackage[] {
  return dependencyLevels(packages).flat()
}
