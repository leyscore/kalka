import { createClipboardAssetActions } from './clipboard/assets'
import { createClipboardCopyActions } from './clipboard/copy'
import { createDeleteActions } from './clipboard/delete'
import { createDuplicateActions } from './clipboard/duplicate'
import { createClipboardExportActions } from './clipboard/export'
import { createClipboardFontActions } from './clipboard/fonts'
import { createPasteActions } from './clipboard/paste'
import { createClipboardPlacementActions } from './clipboard/placement'
import type { EditorContext } from './types'

/** Copying, pasting, placing files, duplicating and deleting layers. */
export function createClipboardActions(ctx: EditorContext) {
  const placement = createClipboardPlacementActions(ctx)
  const fonts = createClipboardFontActions(ctx)
  return {
    ...fonts,
    ...createClipboardCopyActions(ctx),
    ...createClipboardExportActions(ctx),
    ...createPasteActions(ctx, placement, fonts.loadFontsForNodes),
    ...createClipboardAssetActions(ctx),
    ...createDuplicateActions(ctx, placement.duplicateOffset),
    ...createDeleteActions(ctx)
  }
}
