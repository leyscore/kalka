import { ref } from 'vue'

import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

/** The names drawn above layers that a double-click renames in place. */
export type CanvasLabelKind = `${'section' | 'frame'}-title` | 'component-label'

export interface CanvasLabelEdit {
  kind: CanvasLabelKind
  /** The layer named. */
  nodeId: string
  /** What is typed so far. */
  value: string
}

/** The name being edited on the canvas, one at a time; an empty one keeps the layer's name. */
export function createCanvasLabelEdit(editor: Editor) {
  const edit = ref<CanvasLabelEdit | null>(null)

  function start(kind: CanvasLabelKind, { id, name }: SceneNode) {
    edit.value = { nodeId: id, kind, value: name }
  }

  function update(value: string) {
    if (edit.value) edit.value.value = value
  }

  function commit() {
    const typed = edit.value
    edit.value = null
    const node = typed && editor.graph.getNode(typed.nodeId)
    const name = typed?.value.trim()
    if (node && name && name !== node.name)
      editor.updateNodeWithUndo(node.id, { name }, 'Rename layer')
  }

  function cancel() {
    edit.value = null
  }

  return { edit, start, update, commit, cancel }
}
