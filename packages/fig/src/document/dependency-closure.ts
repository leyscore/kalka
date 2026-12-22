import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { idOf, parentIdOf, type SourceIndex } from '../instance-overrides/source-index'
import { componentDependencies, slotContentDependencies } from './component/dependencies'
import { createResourceResolver } from './resource-reference'
import { styleDependencies } from './style-dependencies'

type Sources = SourceIndex['sources']
type Ids = ReadonlySet<string>

/** The records some pages need of a document, and those they need that it does not have. */
export interface SceneDependencyClosure {
  /** The pages, components, slot contents and styles read, each with all the layers in it. */
  contentIds: Ids
  /** What holds them, which is read without the other layers it holds. */
  ancestorIds: Ids
  /** Parents that are not in the file, without which nothing says where their layers go. */
  missingIds: Ids
  /** Components deleted since, of which instances only keep what they saved. */
  missingComponentIds: Ids
  /** Frames that instances fill their slots with and that are not in the file. */
  missingSlotContentIds: Ids
  /** The keys of components a property offers from a library the file has no copy of. */
  externalPreferredKeys: Ids
}

interface References {
  resolve: ReturnType<typeof createResourceResolver>
  ids: Ids
}

/** Kept by document: a large page is read in many steps, and each collects what it needs. */
const referencesOf = new WeakMap<readonly NodeChange[], References>()

function documentReferences(changes: readonly NodeChange[], sources: Sources): References {
  const known = referencesOf.get(changes)
  if (known) return known
  const references = { resolve: createResourceResolver(changes), ids: new Set(sources.keys()) }
  referencesOf.set(changes, references)
  return references
}

/** The records to start from: the layers asked for, else the pages asked for or every visible one. */
function startingIds(
  changes: readonly NodeChange[],
  sources: Sources,
  pageIds: Ids | undefined,
  layerIds: Ids | undefined
): string[] {
  const isPage = (id: string | undefined) => sources.get(id ?? '')?.type === 'CANVAS'
  for (const id of pageIds ?? []) if (!isPage(id)) throw new Error(`Unknown page ${id}`)
  if (!layerIds) {
    if (pageIds) return [...pageIds]
    const visible = changes.filter((change) => change.type === 'CANVAS' && !change.internalOnly)
    return visible.flatMap((page) => idOf(page) ?? [])
  }
  for (const id of layerIds) {
    const layer = sources.get(id)
    const page = layer && parentIdOf(layer)
    if (!page || !isPage(page) || pageIds?.has(page) === false)
      throw new Error(`Not a top-level layer of a selected page: ${id}`)
  }
  return [...layerIds]
}

/** Everything that holds the given records, and the parents they name that do not exist. */
function holdersOf(sources: Sources, ids: Iterable<string>) {
  const ancestorIds = new Set<string>()
  const missingIds = new Set<string>()
  for (const id of ids) {
    const chain = new Set<string>()
    let current = id
    // Above a holder found from another record, everything is found already.
    while (chain.size === 0 || !ancestorIds.has(current)) {
      if (chain.size > 0) ancestorIds.add(current)
      chain.add(current)
      const record = sources.get(current)
      if (!record) missingIds.add(current)
      const parent = record && parentIdOf(record)
      if (parent === undefined) break
      if (chain.has(parent)) throw new Error(`Cyclic source hierarchy at ${parent}`)
      current = parent
    }
  }
  return { ancestorIds, missingIds }
}

/**
 * Follows some pages through everything their layers use: components, the content of slots and
 * styles, wherever the file keeps them. `layerIds` narrows a page to some of its own layers.
 * Records may be headers, which `whole` reads the rest of.
 */
export function collectSceneDependencies(
  changes: readonly NodeChange[],
  pageIds: Ids | undefined,
  { sources, children }: SourceIndex,
  whole: (record: NodeChange) => NodeChange = (record) => record,
  layerIds?: Ids
): SceneDependencyClosure {
  const references = documentReferences(changes, sources)
  const contentIds = new Set<string>()
  const missingComponentIds = new Set<string>()
  const missingSlotContentIds = new Set<string>()
  const externalPreferredKeys = new Set<string>()

  const pending = startingIds(changes, sources, pageIds, layerIds)
  const follow = (ids: Iterable<string>, missing: Set<string>) => {
    for (const id of ids)
      if (sources.has(id)) pending.push(id)
      else missing.add(id)
  }
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const header = sources.get(id)
    if (!header || contentIds.has(id)) continue
    contentIds.add(id)
    const record = whole(header)
    for (const child of children.get(id) ?? []) pending.push(idOf(child) ?? '')
    for (const style of styleDependencies(record, references.resolve, references.ids))
      pending.push(style)
    const components = componentDependencies(record, references.resolve, (key) =>
      externalPreferredKeys.add(key)
    )
    follow(components, missingComponentIds)
    follow(slotContentDependencies(record), missingSlotContentIds)
  }

  return {
    contentIds,
    ...holdersOf(sources, contentIds),
    missingComponentIds,
    missingSlotContentIds,
    externalPreferredKeys
  }
}
