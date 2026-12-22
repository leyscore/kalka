import type { SceneNode } from '@kalka/scene-graph'
import { useDesignCheckMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { issueAction } from '@/app/editor/design-check/fix'
import type { DesignIssue } from '@/app/editor/design-check/issue'
import { issueDetail, issueSwatch } from '@/app/editor/design-check/rules'
import { IconFrame, sceneLayerIcon } from '@/app/editor/icons/layers'

import type { IssueLine } from './types'

/** Writes an issue's line from the layer it is about, as `layer` finds it now. */
export function useIssueLine(layer: (id: string) => SceneNode | undefined) {
  const store = useEditorStore()
  const messages = useDesignCheckMessages()

  function pageName(id: string): string | null {
    if (id === store.state.currentPageId) return null
    return messages.value.onPage({ page: store.graph.getNode(id)?.name ?? '' })
  }

  return function describe(issue: DesignIssue): IssueLine {
    const node = layer(issue.nodeId)
    const shared = {
      detail: issueDetail(issue, messages.value),
      swatch: issueSwatch(issue),
      page: pageName(issue.pageId),
      selected: store.state.selectedIds.has(issue.nodeId),
      missing: !node
    }
    if (!node) {
      return { ...shared, layer: issue.nodeName, icon: IconFrame, action: null, hidden: false }
    }
    return {
      ...shared,
      layer: node.name,
      icon: sceneLayerIcon(node),
      action: issueAction(issue, messages.value),
      hidden: store.graph.closest(node.id, ({ visible }) => !visible) !== undefined
    }
  }
}
