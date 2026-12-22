import { shallowRef, watch, type ShallowRef } from 'vue'

import { useEditorEvent } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'

/**
 * Reads single layers so that whoever reads one is recomputed when that layer changes, and only
 * then: the graph itself is not reactive, and following the whole scene would redraw every row
 * on every edit. While `paused`, changes are noted and told once it ends.
 */
export function useLayerWatch(paused: () => boolean) {
  const store = useEditorStore()
  const scene = shallowRef(0)
  const layers = new Map<string, ShallowRef<number>>()
  let missed = false

  function sceneChanged() {
    missed = paused()
    if (missed) return
    // Every reader comes back for its layer, which leaves out those no longer read.
    layers.clear()
    scene.value++
  }

  function layerChanged(id: string) {
    const layer = layers.get(id)
    if (!layer) return
    if (paused()) missed = true
    else layer.value++
  }

  watch(paused, (still) => {
    if (!still && missed) sceneChanged()
  })

  useEditorEvent('node:updated', (id, changes) => {
    // Hiding a layer hides what is inside it, and a page's name shows on the rows of its layers.
    const reaches = 'visible' in changes || store.graph.getNode(id)?.type === 'CANVAS'
    if (reaches) sceneChanged()
    else layerChanged(id)
  })
  useEditorEvent('node:created', ({ id }) => layerChanged(id))
  useEditorEvent('node:deleted', (id) => layerChanged(id))
  useEditorEvent('node:reparented', sceneChanged)
  useEditorEvent('nodes:loaded', sceneChanged)
  useEditorEvent('graph:replaced', sceneChanged)

  return function layer(id: string) {
    void scene.value
    let known = layers.get(id)
    if (!known) layers.set(id, (known = shallowRef(0)))
    void known.value
    return store.graph.getNode(id)
  }
}
