import type { BuiltinIOFormatId } from '@kalka/core/io'

import { exportFramesToPDF } from '@/app/document/export/frames-pdf'
import { requestWriteAccess } from '@/app/document/io/capability'
import { duplicateDocument } from '@/app/document/io/duplicate'
import { revertToSaved } from '@/app/document/io/revert'
import { requestNamedVersion } from '@/app/document/versions/save-request'
import type { EditorStore } from '@/app/editor/active-store'
import {
  pasteClipboardToReplace,
  pasteOverSelection
} from '@/app/editor/clipboard/paste-on-selection'
import { placeImage } from '@/app/editor/clipboard/place-image'
import { copyLayersAsPNG } from '@/app/editor/clipboard/png'
import {
  copySelectionProperties,
  pasteClipboardProperties
} from '@/app/editor/clipboard/properties'
import { executeClipboardCommand } from '@/app/editor/clipboard/system'
import { pickColorForSelection } from '@/app/editor/color/eyedropper'
import { openFind } from '@/app/editor/find/state'
import { openGenerate } from '@/app/editor/generate/dialog'
import { openLaunchDialog } from '@/app/editor/launch/dialog'
import { copySelectionLink } from '@/app/editor/selection/link'
import { rasterizeSelection } from '@/app/editor/selection/rasterize'
import { requestRenameSelection } from '@/app/editor/selection/rename-dialog'
import { toggleSelectionThumbnail } from '@/app/editor/selection/thumbnail'
import { openVariablesDialog } from '@/app/editor/tokens/dialog'
import { presentInWindow } from '@/app/prototype/preview-window'
import { setDefaultProperties } from '@/app/settings/preferences/apply'
import { openNewEditorWindow } from '@/app/shell/editor-windows'
import { moveActiveTabToNewWindow } from '@/app/shell/editor-windows/move'
import { openShortcutsHelp } from '@/app/shell/keyboard/help'
import { resetPanelWidths } from '@/app/shell/layout-storage'
import {
  importClaudeDesignDialog,
  openFileDialog,
  openFolderDialog,
  saveAsFolderDialog
} from '@/app/shell/menu/files'
import { PREFERENCE_MENU_ACTIONS } from '@/app/shell/menu/preference-actions'
import { createTextMenuActions } from '@/app/shell/menu/text-actions'
import { createTextStyleActions } from '@/app/shell/menu/text-style'
import { createVectorMenuActions } from '@/app/shell/menu/vector-actions'
import { createViewMenuActions } from '@/app/shell/menu/view-actions'
import { toggleIslands } from '@/app/shell/workspace/islands'
import { saveDocumentToStorage } from '@/app/storage/workspace/save'
import { activeTab, closeTab, createTab } from '@/app/tabs'
import { reopenClosedTab } from '@/app/tabs/reopen'

export type MenuActions = Partial<Record<string, () => void>>

function fileActions(store: EditorStore) {
  const exportAs = (format: BuiltinIOFormatId) => () => {
    if (store.state.selectedIds.size > 0) void store.exportSelection(1, format)
  }
  return {
    new: () => void createTab(),
    'new-window': () => void openNewEditorWindow(),
    'move-tab-to-new-window': moveActiveTabToNewWindow,
    open: () => void openFileDialog(),
    'open-folder': () => void openFolderDialog(),
    'import-claude-design': () => void importClaudeDesignDialog(),
    'place-image': placeImage,
    save: () => void store.saveFigFile(),
    'save-as': () => void store.saveFigFileAs(),
    'save-as-folder': () => void saveAsFolderDialog(store),
    'save-to-storage': () => void saveDocumentToStorage(store),
    'duplicate-file': () => void duplicateDocument(store),
    'save-to-version-history': requestNamedVersion,
    'revert-to-saved': () => void revertToSaved(store),
    'export-selection': exportAs('png'),
    'export-png': exportAs('png'),
    'export-svg': exportAs('svg'),
    'export-pptx': exportAs('pptx'),
    'export-fig': exportAs('fig'),
    'export-frames-pdf': () => void exportFramesToPDF(store),
    'prepare-launch': openLaunchDialog,
    'color-profile-srgb': () => store.setDocumentColorSpace('srgb'),
    'color-profile-p3': () => store.setDocumentColorSpace('display-p3'),
    'color-profile-convert-srgb': () => store.setDocumentColorSpace('srgb', 'convert'),
    'color-profile-convert-p3': () => store.setDocumentColorSpace('display-p3', 'convert'),
    autosave: () => {
      const enabled = !store.state.autosaveEnabled
      store.state.autosaveEnabled = enabled
      // In the browser, the click that turns autosave on is when the file may be granted.
      const { handle } = store.getSourceIdentity()
      if (enabled && handle) void requestWriteAccess(handle)
    },
    close: () => {
      if (activeTab.value) void closeTab(activeTab.value.id)
    },
    'reopen-closed-tab': () => void reopenClosedTab()
  }
}

function editActions(store: EditorStore) {
  const clipboard = (operation: 'copy' | 'cut' | 'paste') => () =>
    void executeClipboardCommand(store, operation)
  return {
    copy: clipboard('copy'),
    cut: clipboard('cut'),
    paste: clipboard('paste'),
    'paste-over-selection': () => void pasteOverSelection(store),
    'paste-to-replace': () => void pasteClipboardToReplace(store),
    'copy-properties': () => void copySelectionProperties(store),
    'paste-properties': () => void pasteClipboardProperties(store),
    'set-default-properties': () => void setDefaultProperties(store),
    'pick-color': () => void pickColorForSelection(store),
    'copy-link': () => void copySelectionLink(store),
    'copy-as-png': () => void copyLayersAsPNG(store, [...store.state.selectedIds]),
    'selection.rename': () => requestRenameSelection(store),
    find: openFind
  }
}

/** Figma's Previous page and Next page: the page above or below the one shown, if any. */
export function showAdjacentPage(store: EditorStore, step: 1 | -1): void {
  const pages = store.graph.getPages()
  const shown = pages.findIndex(({ id }) => id === store.state.currentPageId)
  if (shown === -1) return
  const target = pages.find((_, index) => index === shown + step)
  if (target) void store.switchPage(target.id)
}

function viewActions(store: EditorStore) {
  /** Zooms about the middle of the window, as a turn of the wheel there would. */
  const zoomBy = (delta: number) => () =>
    store.applyZoom(delta, window.innerWidth / 2, window.innerHeight / 2)
  const split = (direction: 'horizontal' | 'vertical') => () =>
    store.splitPane(store.activePaneId.value, direction)
  /** Shows or hides something drawn on the canvas; what was never set shows as `unset` says. */
  const toggleDrawn =
    (
      key:
        | 'showRulers'
        | 'showPixelGrid'
        | 'showLayoutGrids'
        | 'showScreenArrows'
        | 'showRemoteCursors',
      unset = false
    ) =>
    () => {
      store.state[key] = !(store.state[key] ?? unset)
      store.requestRepaint()
    }
  return {
    'zoom-in': zoomBy(-100),
    'zoom-out': zoomBy(100),
    'zoom-50': () => store.zoomToLevel(0.5),
    'zoom-200': () => store.zoomToLevel(2),
    'zoom-previous-frame': () => void store.zoomToAdjacentFrame(-1, { animate: true }),
    'zoom-next-frame': () => void store.zoomToAdjacentFrame(1, { animate: true }),
    'previous-page': () => showAdjacentPage(store, -1),
    'next-page': () => showAdjacentPage(store, 1),
    'view-split-right': split('horizontal'),
    'view-split-down': split('vertical'),
    variables: () => openVariablesDialog(store),
    'view-rulers': toggleDrawn('showRulers'),
    'view-pixel-grid': toggleDrawn('showPixelGrid', true),
    'view-layout-grids': toggleDrawn('showLayoutGrids', true),
    'view-screen-arrows': toggleDrawn('showScreenArrows', true),
    'view-multiplayer-cursors': toggleDrawn('showRemoteCursors'),
    ...createViewMenuActions(store),
    'keyboard-shortcuts': openShortcutsHelp,
    'toggle-ui': () => {
      store.state.showUI = !store.state.showUI
    },
    'toggle-islands': () => toggleIslands(store),
    'reset-panel-widths': resetPanelWidths,
    'toggle-preview': () => store.togglePlay(),
    'preview-window': () => presentInWindow(store)
  }
}

function layerActions(store: EditorStore) {
  const align = (axis: 'horizontal' | 'vertical', side: 'min' | 'center' | 'max') => () =>
    store.alignNodes([...store.state.selectedIds], axis, side)
  return {
    'insert-icon': () => {
      store.state.iconPickerOpen = true
    },
    'generate-image': () => openGenerate('image'),
    'generate-svg': () => openGenerate('svg'),
    'collapse-layers': () => store.collapseLayers(),
    'rasterize-selection': () => void rasterizeSelection(store),
    'set-thumbnail': () => toggleSelectionThumbnail(store),
    'arrange.align-left': align('horizontal', 'min'),
    'arrange.align-center': align('horizontal', 'center'),
    'arrange.align-right': align('horizontal', 'max'),
    'arrange.align-top': align('vertical', 'min'),
    'arrange.align-middle': align('vertical', 'center'),
    'arrange.align-bottom': align('vertical', 'max')
  }
}

/**
 * What each menu item does to the open document, by item. The menu behind the logo, the command
 * palette and the native menu all run these; items that run an editor command are not listed.
 */
export function createEditorMenuActions(store: EditorStore): MenuActions {
  return {
    ...fileActions(store),
    ...editActions(store),
    ...viewActions(store),
    ...layerActions(store),
    ...createVectorMenuActions(store),
    ...createTextStyleActions(store),
    ...createTextMenuActions(store),
    ...PREFERENCE_MENU_ACTIONS
  }
}
