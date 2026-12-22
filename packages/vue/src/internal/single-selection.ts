import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

/** The selected layer when there is exactly one: many panels edit one layer at a time. */
export function singleSelection(editor: Editor): SceneNode | undefined {
  const [layer, ...others] = editor.getSelectedNodes()
  return others.length === 0 ? layer : undefined
}
