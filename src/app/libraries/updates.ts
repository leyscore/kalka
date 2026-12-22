import { reapplyInstanceComponentProperties } from '@kalka/core/editor'
import {
  libraryAssetForComponent,
  materializeLibraryAsset,
  planOutdatedLibraryInstances,
  type ComponentLibraryRevision,
  type LibraryInstanceUpdate,
  type LibrarySummary
} from '@kalka/core/library'
import type { SceneGraph } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/session'

import type { LibraryRevisions } from './revisions'

/** Some instances of a library's asset. */
export interface LibraryAssetInstances {
  libraryId: string
  assetKey: string
  instanceIds: string[]
}

/** The instances of an asset that show an older version of it than the library's latest. */
export interface LibraryAssetUpdateGroup extends LibraryAssetInstances {
  name: string
}

/** One name for an asset of a library, as the assets panel and a drag from it carry it. */
export const libraryAssetId = (libraryId: string, assetKey: string): string =>
  `${libraryId}:${assetKey}`

/** The page a layer is on. */
export function pageIdOf(graph: SceneGraph, nodeId: string): string | null {
  return graph.closest(nodeId, (node) => node.type === 'CANVAS')?.id ?? null
}

/** Whether a layer is on a page people see, not in the document's copies of libraries. */
function isOnVisiblePage(graph: SceneGraph, nodeId: string): boolean {
  const page = graph.getNode(pageIdOf(graph, nodeId) ?? '')
  return page !== undefined && !page.internalOnly
}

/**
 * Finds what a document could update, without bringing anything of it into the document. An asset
 * that is the same in both revisions is left out: moving its instances would change nothing.
 */
export async function findUpdateGroups(
  graph: SceneGraph,
  libraries: LibrarySummary[],
  revisions: LibraryRevisions
): Promise<LibraryAssetUpdateGroup[]> {
  const latestIds = new Map(libraries.map((item) => [item.libraryId, item.latestRevisionId]))
  const groups = new Map<string, LibraryAssetUpdateGroup>()

  /** The group for a component's instances, or null when they are up to date. */
  const groupFor = async (componentId: string): Promise<LibraryAssetUpdateGroup | null> => {
    const identity = libraryAssetForComponent(graph, componentId)
    const latestId = identity && latestIds.get(identity.libraryId)
    if (!latestId || latestId === identity.revisionId) return null
    const { libraryId, assetKey, revisionId } = identity
    const versionIn = (revision: ComponentLibraryRevision | null) =>
      revision?.manifest.assets.find((asset) => asset.key === assetKey)
    const latest = versionIn(await revisions.tryGet(libraryId, latestId))
    if (!latest) return null
    // A version that can no longer be read may differ, so its instances are offered the update.
    const shown = versionIn(await revisions.tryGet(libraryId, revisionId))
    if (shown?.contentHash === latest.contentHash) return null
    const id = libraryAssetId(libraryId, assetKey)
    const group = groups.get(id) ?? { libraryId, assetKey, name: latest.name, instanceIds: [] }
    groups.set(id, group)
    return group
  }

  const byComponent = new Map<string, LibraryAssetUpdateGroup | null>()
  for (const { id, componentId } of graph.nodesOfType('INSTANCE')) {
    if (!componentId) continue
    let group = byComponent.get(componentId)
    if (group === undefined) {
      group = await groupFor(componentId)
      byComponent.set(componentId, group)
    }
    if (group && isOnVisiblePage(graph, id)) group.instanceIds.push(id)
  }
  return libraries.flatMap(({ libraryId }) =>
    [...groups.values()].filter((group) => {
      return group.libraryId === libraryId && group.instanceIds.length > 0
    })
  )
}

/** Keeps the instances on one page, and the groups that have some there. */
export function updateGroupsOnPage(
  graph: SceneGraph,
  groups: LibraryAssetUpdateGroup[],
  pageId: string
): LibraryAssetUpdateGroup[] {
  return groups
    .map((group) => ({
      ...group,
      instanceIds: group.instanceIds.filter((id) => pageIdOf(graph, id) === pageId)
    }))
    .filter((group) => group.instanceIds.length > 0)
}

/** Brings an asset's version from `revision` into the document and plans the move to it. */
export function planGroupUpdate(
  graph: SceneGraph,
  revision: ComponentLibraryRevision,
  { assetKey, instanceIds }: LibraryAssetInstances
): LibraryInstanceUpdate[] {
  materializeLibraryAsset(graph, revision, assetKey)
  return planOutdatedLibraryInstances(graph, revision, new Set([assetKey]), new Set(instanceIds))
}

/** Moves instances to their new components, as one step that Undo takes back. */
export function moveInstances(
  editor: EditorStore,
  moves: LibraryInstanceUpdate[],
  label: string
): void {
  const show = (component: 'componentId' | 'previousComponentId') => () => {
    for (const move of moves) {
      editor.graph.swapInstanceComponent(move.instanceId, move[component])
      reapplyInstanceComponentProperties(editor, move.instanceId)
    }
    editor.requestRender()
  }
  const forward = show('componentId')
  forward()
  editor.pushUndoEntry({ label, forward, inverse: show('previousComponentId') })
}
