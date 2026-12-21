import { uniq } from 'es-toolkit/array'
import { computed, shallowRef, type Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'

import {
  MAX_REFERENCED_NODES,
  resolveReferencedNodes,
  type ReferencedNode
} from '@/app/ai/chat/context'

/** The layers the message is about, added and removed with the canvas selection. */
export function useLayerReferences(editor: Editor, selection: Readonly<Ref<Set<string>>>) {
  const ids = shallowRef<string[]>([])
  const layers = computed(() => resolveReferencedNodes(editor.graph, ids.value))

  const attached = computed(() => ids.value.filter((id) => selection.value.has(id)).length)
  /** Whether the message is already about everything selected. */
  const pointed = computed(() => attached.value > 0 && attached.value === selection.value.size)
  const canPoint = computed(
    () =>
      selection.value.size > 0 && (attached.value > 0 || layers.value.length < MAX_REFERENCED_NODES)
  )

  /** Adds the selection, or takes it off when any of it is already there. */
  function togglePoint() {
    if (attached.value > 0) {
      ids.value = ids.value.filter((id) => !selection.value.has(id))
    } else {
      const wanted = [...ids.value, ...selection.value]
      ids.value = resolveReferencedNodes(editor.graph, wanted).map((layer) => layer.id)
    }
  }

  return {
    layers,
    pointed,
    canPoint,
    togglePoint,
    remove(layer: ReferencedNode) {
      ids.value = ids.value.filter((id) => id !== layer.id)
    },
    /** Hands the layers over and starts empty. */
    take(): ReferencedNode[] {
      const taken = layers.value
      ids.value = []
      return taken
    },
    /** Takes back layers that were not sent, ahead of any added since. */
    putBack(unsent: readonly ReferencedNode[]) {
      ids.value = uniq([...unsent.map((layer) => layer.id), ...ids.value])
    }
  }
}
