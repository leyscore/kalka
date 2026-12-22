import type { createClipboardActions } from '#core/editor/clipboard'
import type { CopyOptions } from '#core/editor/clipboard/copy'
import type { createSelectionActions } from '#core/editor/selection'

/** The clipboard's commands as an editor has them: those on layers take the selected ones. */
export function createClipboardBridge(
  { deleteNodes: _, ...clipboard }: ReturnType<typeof createClipboardActions>,
  { getSelectedNodes }: ReturnType<typeof createSelectionActions>
) {
  return {
    ...clipboard,
    duplicateSelected: () => clipboard.duplicateSelected(getSelectedNodes()),
    prepareCopy: (options?: CopyOptions) => clipboard.prepareCopy(getSelectedNodes(), options)
  }
}
