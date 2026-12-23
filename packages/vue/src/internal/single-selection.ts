import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

import { firstTwoSelected } from '#vue/internal/selected-layers'

/** The selected layer when there is exactly one: many panels edit one layer at a time. */
export function singleSelection(editor: Editor): SceneNode | undefined {
  const [layer, another] = firstTwoSelected(editor)
  return layer && !another ? { ...layer } : undefined
}
