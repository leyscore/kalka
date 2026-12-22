import { computed, ref, watch } from 'vue'

import { createShaderLayer, type SceneNode } from '@kalka/scene-graph'
import { useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import {
  OPTIONAL_SECTIONS,
  optionalSections,
  type OptionalSection
} from '@/app/editor/design-panel/optional'
import type { LayerTraits } from '@/app/editor/design-panel/subject'
import { defaultLayoutGrid } from '@/components/properties/layout/guides/defaults'

/**
 * Which optional sections the layer shows, the ones it uses and the ones opened from the menu
 * beside its name, and which of them still wait in that menu.
 */
export function useOptionalSections(layer: () => SceneNode, traits: () => LayerTraits) {
  const store = useEditorStore()
  /** Opened by hand, until another layer is selected. */
  const opened = ref<OptionalSection[]>([])
  /** The one to bring into view, since most open below the fold. */
  const latest = ref<OptionalSection | null>(null)
  watch(
    () => layer().id,
    () => {
      opened.value = []
      latest.value = null
    }
  )

  const uses = useSceneComputed(() =>
    optionalSections(store.graph, layer(), traits(), store.getTweaks(layer().id) !== undefined)
  )
  const shows = (id: OptionalSection) => uses.value[id].used || opened.value.includes(id)
  const hidden = computed(() => OPTIONAL_SECTIONS.filter((id) => !shows(id)))
  const waiting = computed(() => hidden.value.filter((id) => uses.value[id].offered))

  /** A shader and a layout guide start with one, as their own + does; the others start empty. */
  function open(id: OptionalSection) {
    const { id: nodeId } = layer()
    if (id === 'shader')
      store.updateNodeWithUndo(nodeId, { shader: createShaderLayer() }, 'Add shader')
    else if (id === 'guides')
      store.updateNodeWithUndo(nodeId, { layoutGrids: [defaultLayoutGrid()] }, 'Add layout guide')
    else opened.value = [...opened.value, id]
    latest.value = id
  }

  return { hidden, waiting, latest, open }
}
