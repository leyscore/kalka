import { computed, type ComputedRef } from 'vue'

import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

import { MIXED, type MixedValue } from '#vue/controls/node-props/use'

/** What the controls of a panel are given about these layers, selected together. */
export function panelOf(editor: Editor, ...ids: string[]) {
  const nodes = computed(() => ids.flatMap((id) => editor.graph.getNode(id) ?? []))
  const isMulti: ComputedRef<boolean> = computed(() => ids.length > 1)
  return {
    editor,
    nodes,
    node: computed(() => (isMulti.value ? null : (nodes.value.at(0) ?? null))),
    isMulti,
    merged<K extends keyof SceneNode>(field: K): MixedValue<SceneNode[K]> {
      const [first, ...others] = nodes.value.map((node) => node[field])
      return others.every((value) => value === first) ? first : MIXED
    }
  }
}
