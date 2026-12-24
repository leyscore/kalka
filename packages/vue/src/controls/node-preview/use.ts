import { tryOnScopeDispose } from '@vueuse/core'
import { getCurrentInstance, onDeactivated } from 'vue'

import type { Editor, NodePreview } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

/** The same change for every layer, or one worked out for each. */
export type PreviewChanges = Partial<SceneNode> | ((id: string) => Partial<SceneNode>)

/** Remembers which layers an edit began on, so finishing it never touches a newer selection. */
export function useNodePreview(editor: Editor) {
  let current: { preview: NodePreview; ids: string[] } | undefined

  /** Ends the edit first, so one that fails still frees the next. */
  function end(how: 'commit' | 'cancel') {
    const ended = current
    current = undefined
    ended?.preview[how]()
  }
  const commit = () => end('commit')
  const cancel = () => end('cancel')

  /** Shows `changes` on the layers; the first call decides which, until commit or cancel. */
  function update(ids: readonly string[], changes: PreviewChanges, label: string) {
    if (!current && ids.length === 0) return
    current ??= { preview: editor.beginNodePreview(label), ids: [...ids] }
    const { preview, ids: targets } = current
    try {
      for (const id of targets)
        preview.update(id, typeof changes === 'function' ? changes(id) : changes)
    } catch (error) {
      cancel()
      throw error
    }
  }

  tryOnScopeDispose(cancel)
  if (getCurrentInstance()) onDeactivated(cancel)
  return { update, commit, cancel }
}
