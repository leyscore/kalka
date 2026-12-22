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
