import { computed, shallowRef } from 'vue'

import { designJSXElement, selectionToJSXWithLayers } from '@kalka/design-jsx'
import { useDesignCheckMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'

import type { CodeSource } from '../source'
import { codeLayerIssues } from './issues'
import type { CodeLayers, LayerLinkSource, LayerSync } from './links'

/** Ties the Code tab's code to the canvas: what its editor shows of the layers, and marks there. */
export function useCodeLayers(source: () => CodeSource) {
  const messages = useDesignCheckMessages()
  const store = useEditorStore()
  const links = shallowRef<LayerLinkSource | null>(null)

  const issues = computed(() => {
    const checked = store.designCheck.snapshot.value
    return checked?.pageId === store.state.currentPageId
      ? codeLayerIssues(checked.issues, source(), messages.value)
      : []
  })

  const sync: LayerSync = {
    describe: (layerId) => designJSXElement(layerId, store.graph),
    snippet(layerId) {
      const { code, layerIds } = selectionToJSXWithLayers([layerId], store.graph)
      return code ? { code, layerIds } : null
    }
  }

  return {
    links,

    /** All of it, for the editor; only Design JSX is patched where layers change. */
    linked: computed<CodeLayers>(() => ({
      links: links.value,
      issues: issues.value,
      sync: source() === 'design-jsx' ? sync : undefined
    })),

    /** Marks the first of an element's layers still on the canvas, apart from hover. */
    markActive(layerIds: readonly string[] | null) {
      store.setCodeFocusNode(layerIds?.find((id) => store.graph.getNode(id)) ?? null)
    }
  }
}
