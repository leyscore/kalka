import { tryOnScopeDispose } from '@vueuse/core'
import { shallowRef, type ShallowRef } from 'vue'

import type { Editor } from '@kalka/core/editor'

/** How many pages back a document can go, the one it is on included. */
const REMEMBERED = 8

/** The pages visited last, the current one first. Some may have been deleted since. */
export function useRecentPages(
  editor: Pick<Editor, 'onEditorEvent' | 'state'>
): Readonly<ShallowRef<readonly string[]>> {
  const visited = shallowRef<readonly string[]>([])
  /** Another document's pages are not this one's, so opening one starts over. */
  const startOver = () => {
    visited.value = [editor.state.currentPageId]
  }
  startOver()
  tryOnScopeDispose(editor.onEditorEvent('graph:replaced', startOver))
  tryOnScopeDispose(
    editor.onEditorEvent('page:changed', (pageId) => {
      const others = visited.value.filter((id) => id !== pageId)
      visited.value = [pageId, ...others].slice(0, REMEMBERED)
    })
  )
  return visited
}
