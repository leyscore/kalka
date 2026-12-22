import { isEqual } from 'es-toolkit'

import type { Editor } from '@kalka/core/editor'

/**
 * Cuts the selection, and says whether it went. Copying takes time: the layers go only once they
 * are safely copied, and stay if something else was selected in the meantime.
 */
export async function cutOnceCopied(
  editor: Pick<Editor, 'state' | 'deleteSelected'>,
  copy: () => Promise<boolean>
): Promise<boolean> {
  const cut = new Set(editor.state.selectedIds)
  if (!(await copy()) || !isEqual(cut, new Set(editor.state.selectedIds))) return false
  editor.deleteSelected()
  return true
}
