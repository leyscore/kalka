import { computed } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'

import {
  isNodeArrayMixed,
  MIXED,
  sharedValue,
  type MergedNodeSelection
} from '#vue/controls/node-props/helpers'
import { createListItemEdits } from '#vue/controls/node-props/list-items'
import { createFieldScrub } from '#vue/controls/node-props/scrub'
import { useEditor } from '#vue/editor/context'
import { useSelectedNodeState } from '#vue/editor/selection-state/nodes'

/** Stands for a value that the selected layers do not share. */
export { MIXED }

export type { MergedNodeSelection, MixedValue } from '#vue/controls/node-props/helpers'

/** The selection as every property panel reads and edits it, whatever the number of layers. */
export function useNodeProps() {
  const store = useEditor()
  const { node, nodes } = useSelectedNodeState(store)
  const isMulti = computed(() => nodes.value.length > 1)
  const activeNode = computed(() => node.value ?? nodes.value.at(0) ?? null)

  const merged: MergedNodeSelection['merged'] = (key) =>
    sharedValue(nodes.value, (layer) => layer[key])

  /** Every layer of a multiple selection, or the one shown. */
  function targetNodes(): SceneNode[] {
    if (isMulti.value) return nodes.value
    return activeNode.value ? [activeNode.value] : []
  }

  return {
    store,
    node,
    nodes,
    isMulti,
    active: computed(() => node.value !== null || isMulti.value),
    activeNode,
    targetNodes,
    merged,
    prop: <K extends keyof SceneNode>(key: K) => computed(() => merged(key)),
    isArrayMixed: (key: keyof SceneNode) => isNodeArrayMixed(nodes.value, key),
    updateAllWithUndo(patch: Partial<SceneNode>, label: string) {
      for (const { id } of nodes.value) store.updateNodeWithUndo(id, patch, label)
    },
    ...createListItemEdits(store, targetNodes),
    ...createFieldScrub(store)
  }
}
