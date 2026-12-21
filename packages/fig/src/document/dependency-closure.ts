import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { idOf, parentIdOf, type SourceIndex } from '../instance-overrides/source-index'
import { componentDependencies, slotContentDependencies } from './component/dependencies'
import { createResourceResolver } from './resource-reference'
import { styleDependencies } from './style-dependencies'

export interface SceneDependencyClosure {
  /** Live page trees plus explicitly referenced component and slot content trees. */
  contentIds: ReadonlySet<string>
  /** Required ownership containers, without automatically including their siblings. */
  ancestorIds: ReadonlySet<string>
  /** Referenced records the archive lacks: broken hierarchy or style references. */
  missingIds: ReadonlySet<string>
  /** Components instances or defaults reference that Figma has since deleted. */
  missingComponentIds: ReadonlySet<string>
  /** Slot content frames instance assignments name that the archive does not contain. */
  missingSlotContentIds: ReadonlySet<string>
  externalPreferredKeys: ReadonlySet<string>
}

function validatePageSelection(
  sources: ReadonlyMap<string, NodeChange>,
  pageIds?: ReadonlySet<string>
): void {
  if (!pageIds) return
  for (const id of pageIds)
    if (sources.get(id)?.type !== 'CANVAS') throw new Error(`Unknown page ${id}`)
}

interface DocumentLookups {
  resolveReference: ReturnType<typeof createResourceResolver>
  availableIds: ReadonlySet<string>
}

/** Built once per document: a page loaded a few layers at a time collects many closures. */
const lookups = new WeakMap<readonly NodeChange[], DocumentLookups>()

function documentLookups(changes: readonly NodeChange[], index: SourceIndex): DocumentLookups {
  let found = lookups.get(changes)
  if (!found) {
    found = {
      resolveReference: createResourceResolver(changes),
      availableIds: new Set(index.sources.keys())
    }
    lookups.set(changes, found)
  }
  return found
}

/** Roots must be top-level layers of the selected pages. */
function validateRootSelection(
  sources: ReadonlyMap<string, NodeChange>,
  pageIds: ReadonlySet<string> | undefined,
  rootIds: ReadonlySet<string>
): void {
  for (const id of rootIds) {
    const record = sources.get(id)
    const pageId = record && parentIdOf(record)
    if (!pageId || sources.get(pageId)?.type !== 'CANVAS' || (pageIds && !pageIds.has(pageId)))
      throw new Error(`Not a top-level layer of a selected page: ${id}`)
  }
}

/** Ownership chains above content, stopping where an earlier chain already continues. */
function collectAncestors(
  sources: ReadonlyMap<string, NodeChange>,
  contentIds: ReadonlySet<string>,
  ancestorIds: Set<string>,
  missingIds: Set<string>
): void {
  for (const id of contentIds) {
    const visited = new Set<string>([id])
    let node = sources.get(id)
    let parent = node ? parentIdOf(node) : undefined
    while (parent !== undefined) {
      if (visited.has(parent)) throw new Error(`Cyclic source hierarchy at ${parent}`)
      visited.add(parent)
      if (ancestorIds.has(parent)) break
      ancestorIds.add(parent)
      node = sources.get(parent)
      if (!node) {
        missingIds.add(parent)
        break
      }
      parent = parentIdOf(node)
    }
  }
}

/** Plan reachability without deleting records or expanding unrelated internal siblings. */
export function collectSceneDependencies(
  changes: readonly NodeChange[],
  pageIds: ReadonlySet<string> | undefined,
  index: SourceIndex,
  /** The whole record for one of `changes`, when they are headers that leave fields out. */
  whole: (record: NodeChange) => NodeChange = (record) => record,
  /**
   * Top-level layers of the selected pages to read instead of the pages' whole trees, so a large
   * page can load a few artboards at a time. Their pages come in as ancestors.
   */
  rootIds?: ReadonlySet<string>
): SceneDependencyClosure {
  const { resolveReference, availableIds } = documentLookups(changes, index)
  const { sources, children } = index
  const contentIds = new Set<string>()
  const ancestorIds = new Set<string>()
  const externalPreferredKeys = new Set<string>()
  const missingIds = new Set<string>()
  const missingComponentIds = new Set<string>()
  const componentReferences = new Set<string>()
  const slotContentReferences = new Set<string>()
  const missingSlotContentIds = new Set<string>()
  validatePageSelection(sources, pageIds)
  if (rootIds) validateRootSelection(sources, pageIds, rootIds)
  const pending = rootIds
    ? [...rootIds]
    : changes
        .filter(
          (node) =>
            node.type === 'CANVAS' &&
            (pageIds ? pageIds.has(idOf(node) ?? '') : node.internalOnly !== true)
        )
        .flatMap((node) => idOf(node) ?? [])
  while (pending.length) {
    const id = pending.pop()
    if (!id || contentIds.has(id)) continue
    const node = sources.get(id)
    if (!node) {
      if (componentReferences.has(id)) missingComponentIds.add(id)
      else if (slotContentReferences.has(id)) missingSlotContentIds.add(id)
      else missingIds.add(id)
      continue
    }
    contentIds.add(id)
    const record = whole(node)
    const components = componentDependencies(record, resolveReference, (key) =>
      externalPreferredKeys.add(key)
    )
    for (const component of components) componentReferences.add(component)
    const slotContent = slotContentDependencies(record)
    for (const content of slotContent) slotContentReferences.add(content)
    pending.push(
      ...(children.get(id) ?? []).flatMap((child) => idOf(child) ?? []),
      ...styleDependencies(record, resolveReference, availableIds),
      ...components,
      ...slotContent
    )
  }
  collectAncestors(sources, contentIds, ancestorIds, missingIds)
  return {
    contentIds,
    ancestorIds,
    missingIds,
    missingComponentIds,
    missingSlotContentIds,
    externalPreferredKeys
  }
}
