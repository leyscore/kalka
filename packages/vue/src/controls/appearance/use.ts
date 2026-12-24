import { ref } from 'vue'

import { createAppearanceActions } from '#vue/controls/appearance/actions'
import { createPolygonActions, createPolygonState } from '#vue/controls/appearance/polygon'
import { createAppearanceState } from '#vue/controls/appearance/state'
import { useNodeProps } from '#vue/controls/node-props/use'
import { useEditor } from '#vue/editor/context'

/**
 * Returns appearance-related state and actions for the current selection.
 *
 * Use this composable for visibility, opacity, corner-radius, and polygon or star
 * count and ratio controls in property panels.
 */
export function useAppearance() {
  const editor = useEditor()
  const { nodes, node, active, isMulti, merged, updateProp, commitProp } = useNodeProps()

  const selection = { node, nodes, isMulti, merged, expandedCornerNodeId: ref<string | null>(null) }

  return {
    editor,
    nodes,
    node,
    active,
    isMulti,
    updateProp,
    commitProp,
    ...createAppearanceState(selection),
    ...createPolygonState(selection),
    ...createAppearanceActions({ editor, ...selection }),
    ...createPolygonActions(editor, nodes)
  }
}
