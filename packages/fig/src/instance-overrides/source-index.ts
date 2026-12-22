import type { TextStyleLookup } from '#fig/node-change/style/lookup'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import { compareOrderKeys } from '@kalka/scene-graph/order-keys'

/** Looks things up by GUID, and may make each only when it is asked for. */
export type GuidLookup<T> = Pick<ReadonlyMap<string, T>, 'get' | 'has' | 'keys'>

/** The records of a document by GUID, and the layers in each in the order the file saved. */
export interface SourceIndex {
  readonly sources: GuidLookup<NodeChange>
  readonly children: GuidLookup<readonly NodeChange[]>
  /** Finds text styles, which what an instance claims for a text gives way to. */
  readonly textStyle?: TextStyleLookup
}

export function idOf({ guid }: NodeChange): string | undefined {
  return guid && guidToString(guid)
}

export function parentIdOf({ parentIndex }: NodeChange): string | undefined {
  return parentIndex?.guid && guidToString(parentIndex.guid)
}

/** Orders siblings as Figma does, by the text of their positions. */
export function bySavedPosition(left: NodeChange, right: NodeChange): number {
  const [a = '', b = ''] = [left.parentIndex?.position, right.parentIndex?.position]
  return compareOrderKeys(a, b)
}

/** Only the records by GUID, the last one of each. */
export function indexRecords(records: readonly NodeChange[]): Map<string, NodeChange> {
  return new Map(records.flatMap((record) => (record.guid ? [[idOf(record) ?? '', record]] : [])))
}

export function createSourceIndex(records: readonly NodeChange[]): SourceIndex {
  const sources = new Map<string, NodeChange>()
  const children = new Map<string, NodeChange[]>()
  const childrenOf = (parent: string): NodeChange[] => {
    const known = children.get(parent)
    if (known) return known
    const list: NodeChange[] = []
    children.set(parent, list)
    return list
  }
  for (const record of records) {
    const id = idOf(record)
    if (id === undefined) continue
    if (sources.has(id)) throw new Error(`Duplicate source node ${id}`)
    sources.set(id, record)
    const parent = parentIdOf(record)
    if (parent !== undefined) childrenOf(parent).push(record)
  }
  for (const list of children.values()) list.sort(bySavedPosition)
  return { sources, children }
}

/** The definition behind a component's GUID, which may be that of an instance of it. */
export function definitionId({ sources }: SourceIndex, id: string): string {
  const passed = new Set<string>()
  let current = id
  while (!passed.has(current)) {
    passed.add(current)
    const record = sources.get(current)
    const shown = record?.type === 'INSTANCE' ? record.symbolData?.symbolID : undefined
    if (shown) current = guidToString(shown)
  }
  return current
}
