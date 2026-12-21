import { computed, shallowRef } from 'vue'

import { designJSXElement, selectionToJSXWithLayers } from '@kalka/design-jsx'
import { useDesignCheckMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'

import type { CodeSource } from '../source'
import { codeLayerIssues } from './issues'
import type { LayerLinkSource } from './links'

/**
 * Connects the code in the Code tab to canvas layers: which layer each element produced, the
 * design issues to underline, and the layer marked for the element around the cursor.
 */
export function useCodeLayers(source: () => CodeSource) {
  const store = useEditorStore()
  const messages = useDesignCheckMessages()

  return {
    links: shallowRef<LayerLinkSource | null>(null),

    issues: computed(() => {
      const checked = store.designCheck.snapshot.value
      return checked?.pageId === store.state.currentPageId
        ? codeLayerIssues(checked.issues, source(), messages.value)
        : []
    }),

    /** Marks the first of an element's layers still on the canvas, apart from hover. */
    markActive(layerIds: readonly string[] | null) {
      store.setCodeFocusNode(layerIds?.find((id) => store.graph.getNode(id)) ?? null)
    },

    /** A linked layer as Design JSX writes it, the unit code is patched in. */
    describe: (layerId: string) => designJSXElement(layerId, store.graph),

    /** Design JSX for a layer added on the canvas, with the layer of each of its elements. */
    snippet(layerId: string) {
      const { code, layerIds } = selectionToJSXWithLayers([layerId], store.graph)
      return code ? { code, layerIds } : null
    }
  }
}
