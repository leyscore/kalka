import type { Editor } from '@kalka/core/editor'
import type { NumericNodeProperty, SceneNode } from '@kalka/scene-graph'

import { useNodePreview, type PreviewChanges } from '#vue/controls/node-preview/use'

/**
 * Drags a numeric field on several layers: each value is only shown, and the release records one
 * undo step. The layers of the first value stay the edit's, whatever is selected since.
 */
export function usePropScrub(editor: Editor) {
  const preview = useNodePreview(editor)

  function show(nodes: SceneNode[], key: NumericNodeProperty, changes: PreviewChanges) {
    const ids = nodes.map(({ id }) => id)
    preview.update(ids, changes, `Change ${key}`)
  }

  return {
    updateProp: (nodes: SceneNode[], key: NumericNodeProperty, value: number) =>
      show(nodes, key, { [key]: value }),
    /** Previews a change worked out for each node from its current state. */
    updateEach: (
      nodes: SceneNode[],
      key: NumericNodeProperty,
      changes: (node: SceneNode) => Partial<SceneNode>
    ) =>
      show(nodes, key, (id) => {
        const live = editor.graph.getNode(id)
        return live ? changes(live) : {}
      }),
    commitProp: (
      _nodes: SceneNode[],
      _key: NumericNodeProperty,
      _value: number,
      _previous: number
    ) => preview.commit(),
    cancelProp: (_nodes: SceneNode[], _key: NumericNodeProperty) => preview.cancel()
  }
}
