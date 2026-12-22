import type { Editor } from '@kalka/core/editor'

import { useNodePreview, type PreviewChanges } from '#vue/controls/node-preview/use'

/**
 * Shows a value on the canvas while it is hovered in a list, and takes it away when the pointer
 * leaves, the list closes or a choice is made. It goes through the node preview, so the document,
 * its undo history, autosave and collaboration never see the hovered value.
 */
export function useHoverPreview(editor: Editor, label: string) {
  const { cancel, update } = useNodePreview(editor)
  return (ids: readonly string[], changes: PreviewChanges | null) =>
    changes === null ? cancel() : update(ids, changes, label)
}
