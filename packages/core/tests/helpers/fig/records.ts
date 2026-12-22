import type { DerivedSymbolOverride, SymbolOverride } from '@kalka/fig/instance-overrides'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'

import { guid } from './guid'

interface Overrides {
  symbolOverrides?: SymbolOverride[]
  derivedSymbolData?: DerivedSymbolOverride[]
}

/** A record of a file, in the one numbered `parent`, after those that come before it there. */
export function record(
  id: number,
  type: string,
  fields: Partial<NodeChange> = {},
  parent?: number
): NodeChange {
  const made: NodeChange = { ...fields, guid: guid(id), type }
  if (parent !== undefined) {
    made.parentIndex = { guid: guid(parent), position: String.fromCharCode(33 + id) }
  }
  return made
}

/** The record of an instance, with what it changes in the layers of its component. */
export function instanceRecord(
  id: number,
  componentId: number,
  { symbolOverrides, derivedSymbolData }: Overrides = {},
  parent?: number
): NodeChange {
  const own = { symbolID: guid(componentId) }
  const symbolData = symbolOverrides ? { ...own, symbolOverrides } : own
  const fields: Partial<NodeChange> = { symbolData }
  if (derivedSymbolData) fields.derivedSymbolData = derivedSymbolData
  return record(id, 'INSTANCE', fields, parent)
}

/** Points a change of an instance at the layer that the numbered records lead to. */
export const at = (...ids: number[]) => ({ guids: ids.map((id) => guid(id)) })

/** The ids along such a path. */
export const idsAlong = (path: { guids?: Parameters<typeof guidToString>[0][] } | undefined) =>
  (path?.guids ?? []).map(guidToString)

/** A record with all that Figma writes on every one. */
export const fileRecord = (fields: Partial<NodeChange>): NodeChange => ({
  visible: true,
  opacity: 1,
  phase: 'CREATED',
  transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
  ...fields
})

/** The records that a file of one page starts with: its document and that page, 0:0 and 0:1. */
export function pageRecords(
  page: Partial<NodeChange> = {},
  document: Partial<NodeChange> = {}
): NodeChange[] {
  const root = { sessionID: 0, localID: 0 }
  return [
    fileRecord({ guid: root, type: 'DOCUMENT', name: 'Document', ...document }),
    fileRecord({
      guid: { sessionID: 0, localID: 1 },
      parentIndex: { guid: root, position: '!' },
      type: 'CANVAS',
      name: 'Page 1',
      ...page
    })
  ]
}
