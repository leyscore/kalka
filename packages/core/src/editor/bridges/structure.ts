import type { createSelectionActions } from '#core/editor/selection'
import type { createStructureActions } from '#core/editor/structure'

import { boundTo } from './bound'

/** The structure commands that take the selected layers, in place of those on given ones. */
export function createStructureBridge(
  structure: ReturnType<typeof createStructureActions>,
  { getSelectedNode, getSelectedNodes }: ReturnType<typeof createSelectionActions>
) {
  return {
    ...boundTo(getSelectedNode, structure, ['ungroupSelected']),
    ...boundTo(getSelectedNodes, structure, [
      'groupSelected',
      'frameSelection',
      'wrapInAutoLayout',
      'booleanOperationSelected',
      'flattenSelected',
      'outlineStrokeSelected',
      'outlineTextSelected'
    ])
  }
}
