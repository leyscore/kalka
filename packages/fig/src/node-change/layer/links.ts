import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString, isUnsetGuid } from '@kalka/kiwi/fig/guid'
import type { SceneNode, VariableModeMap } from '@kalka/scene-graph'
import type { GUID } from '@kalka/scene-graph/primitives'

import { sharedStyleType } from './values'

/** The id a GUID stands for. The unset GUID, which clears a link or names nothing, has none. */
export function linkedId(guid: Partial<GUID> | null | undefined): string | null {
  const { sessionID, localID } = guid ?? {}
  if (typeof sessionID !== 'number' || typeof localID !== 'number') return null
  return isUnsetGuid({ sessionID, localID }) ? null : guidToString({ sessionID, localID })
}

/** The shared styles a layer uses, and the kind of style it is itself the source of, if any. */
export function styleFields(nc: NodeChange) {
  return {
    sharedStyleType: sharedStyleType(nc.styleType),
    fillStyleId: linkedId(nc.styleIdForFill?.guid),
    strokeStyleId: linkedId(nc.styleIdForStrokeFill?.guid),
    effectStyleId: linkedId(nc.styleIdForEffect?.guid),
    textStyleId: linkedId(nc.styleIdForText?.guid),
    gridStyleId: linkedId(nc.styleIdForGrid?.guid)
  } satisfies Partial<SceneNode>
}

interface SavedModes {
  entries?: Array<{ variableSetID?: { guid?: GUID }; variableModeID?: GUID }>
}

/** The mode the layer picks in each variable collection. */
export function variableModes(nc: NodeChange): VariableModeMap {
  const saved = nc.variableModeBySetMap as SavedModes | undefined
  const modes: VariableModeMap = {}
  for (const { variableSetID, variableModeID } of saved?.entries ?? []) {
    if (variableSetID?.guid && variableModeID)
      modes[guidToString(variableSetID.guid)] = guidToString(variableModeID)
  }
  return modes
}
