import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { visitWithComponents } from './graph-copy'
import type { LibraryAssetType } from './model'

/** Library ids and asset keys end up in file names and URLs, so both keep to safe characters. */
const LIBRARY_ID = /^[a-z0-9][a-z0-9._:-]{0,127}$/i
const ASSET_KEY = /^[a-z0-9][a-z0-9._:/-]{0,255}$/i
const HIDING_PREFIX = /^[._]+/

export type LibraryAssetRoot = SceneNode & { type: LibraryAssetType }

export const isValidLibraryId = (id: string): boolean => LIBRARY_ID.test(id)

export const isValidLibraryAssetKey = (key: string): boolean => ASSET_KEY.test(key)

export function assertLibraryId(id: string): void {
  if (!isValidLibraryId(id)) throw new Error(`Invalid library ID: ${id}`)
}

export function assertLibraryAssetKey(key: string): void {
  if (!isValidLibraryAssetKey(key)) throw new Error(`Invalid library asset key: ${key}`)
}

/** One string for an asset of a library, for maps and messages; neither part can hold a NUL. */
export function libraryAssetIdentityKey(libraryId: string, key: string): string {
  assertLibraryId(libraryId)
  assertLibraryAssetKey(key)
  return [libraryId, key].join('\u0000')
}

export function isAssetRoot(node: SceneNode | undefined): node is LibraryAssetRoot {
  return node?.type === 'COMPONENT' || node?.type === 'COMPONENT_SET'
}

/**
 * Figma keeps a component or a set out of a published library while its name starts with `.` or
 * `_`; Hide when publishing adds a `.` and showing it again takes the prefix away.
 */
export function isHiddenFromPublishing({ name }: Pick<SceneNode, 'name'>): boolean {
  return HIDING_PREFIX.test(name)
}

/** The name that hides a component from publishing, or shows it again. */
export function publishingName(name: string, hidden: boolean): string {
  return (hidden ? '.' : '') + name.replace(HIDING_PREFIX, '')
}

/** Whether a component is a variant, which its set publishes. */
export function isVariant(graph: SceneGraph, node: SceneNode): boolean {
  return node.parentId !== null && graph.getNode(node.parentId)?.type === 'COMPONENT_SET'
}

/** The document's own components and sets that show in a library, in layer order. */
export function publishableLibraryRoots(graph: SceneGraph): LibraryAssetRoot[] {
  return graph
    .nodesOfType('COMPONENT', 'COMPONENT_SET')
    .filter(isAssetRoot)
    .filter((node) => !node.librarySource?.readOnly)
    .filter((node) => !isHiddenFromPublishing(node) && !isVariant(graph, node))
}

/** What names a component in every revision, or null when nothing does. */
export function stableKeyOf(node: SceneNode): string | null {
  return node.componentKey ?? node.sourceLibraryKey ?? node.publishId ?? node.source.id
}

export interface AssetKeyAssignment {
  nodeId: string
  assetKey: string
  /** Whether the component had its key already. */
  existing: boolean
}

/** A key that reads like the component's name. */
function keyFromName(name: string): string {
  const words = name
    .trim()
    .toLowerCase()
    .split(/[^a-z0-9._:/-]+/)
  return words.join('-').replace(/^-+|-+$/g, '') || 'component'
}

/**
 * Gives every component about to be published a key of its own. A key is written once: updates
 * find the component by it, however it is renamed later. Duplicating a frame or a page copies the
 * keys inside, so the first component to hold a key keeps it and the copies get their own. Components the published ones use get
 * one too, so that publishing them later changes nothing in what already uses them.
 */
export function ensureLibraryAssetKeys(
  graph: SceneGraph,
  assetNodeIds?: string[]
): AssetKeyAssignment[] {
  const chosen = assetNodeIds && new Set(assetNodeIds)
  const taken = new Set<string>()
  for (const { componentKey } of graph.nodesSetting('componentKey'))
    if (componentKey && isValidLibraryAssetKey(componentKey)) taken.add(componentKey)

  const freeKey = (name: string) => {
    const wanted = keyFromName(name)
    let key = wanted
    for (let copy = 2; taken.has(key); copy++) key = `${wanted}-${copy}`
    taken.add(key)
    return key
  }

  const assignments: AssetKeyAssignment[] = []
  const roots = publishableLibraryRoots(graph)
  const firstHolders = new Map(roots.toReversed().map((root) => [root.componentKey, root.id]))
  const published = roots.filter(({ id }) => !chosen || chosen.has(id))
  for (const { id, name, componentKey } of published) {
    const existing =
      componentKey !== null &&
      isValidLibraryAssetKey(componentKey) &&
      firstHolders.get(componentKey) === id
    const assetKey = existing ? componentKey : freeKey(name)
    if (!existing) graph.updateNode(id, { componentKey: assetKey })
    assignments.push({ nodeId: id, assetKey, existing })
  }
  const used = visitWithComponents(
    graph,
    published.map((root) => root.id)
  )
  for (const id of used) {
    const node = graph.getNode(id)
    if (!isAssetRoot(node) || node.librarySource || isVariant(graph, node)) continue
    if (!stableKeyOf(node)) graph.updateNode(id, { componentKey: freeKey(node.name) })
  }
  return assignments
}

/** Keys more than one component holds, with the components that do. */
export function duplicateLibraryAssetKeys(graph: SceneGraph): Map<string, string[]> {
  const holders = new Map<string, string[]>()
  const repeated = new Map<string, string[]>()
  for (const { id, componentKey: key } of graph.nodesOfType('COMPONENT', 'COMPONENT_SET')) {
    if (!key) continue
    const ids = holders.get(key) ?? []
    ids.push(id)
    holders.set(key, ids)
    if (ids.length > 1) repeated.set(key, ids)
  }
  return repeated
}
