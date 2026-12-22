import { nodeToXPath } from '@kalka/core/xpath'

import type { AutomationTarget } from '@/app/automation/bridge/target'

/** The selected layers that still exist, each with its size and its place in the document. */
export function describeSelection({ store }: AutomationTarget) {
  const { graph, state } = store
  return [...state.selectedIds].flatMap((id) => {
    const layer = graph.getNode(id)
    if (!layer) return []
    const { name, type } = layer
    const [width, height] = [layer.width, layer.height].map(Math.round)
    return { id, name, type, width, height, xpath: nodeToXPath(graph, id) }
  })
}
