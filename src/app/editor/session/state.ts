import { createDefaultEditorState, type EditorState } from '@kalka/core/editor'
import type { DocumentColorSpace } from '@kalka/scene-graph'

import type { EditorPreparation } from '@/app/editor/preparation/types'
import { storedDefaultProperties } from '@/app/editor/selection/default-properties'
import type { NodeEditState } from '@/app/editor/vector/types'
import { appPreferences } from '@/app/settings/preferences/store'
import { resolvedAppTheme } from '@/app/shell/theme'

/** The dialogs a document opens, from the toolbar, a menu or the palette. */
interface OpenDialogs {
  variablesOpen: boolean
  iconPickerOpen: boolean
  renameSelectionOpen: boolean
}

/** What a phone shows around the canvas, which has room for one thing at a time. */
interface MobileLayout {
  activeRibbonTab: 'panels' | 'code' | 'ai'
  panelMode: 'layers' | 'design'
  mobileDrawerSnap: 'closed' | 'half' | 'full'
}

/** What the app keeps of an open document besides what the editor does. */
interface DocumentWindow extends OpenDialogs, MobileLayout {
  /** What opens the document or changes its page, while that is under way. */
  preparation: EditorPreparation | null
  autosaveEnabled: boolean
  /** The document's own color space, kept here for the interface to follow. */
  documentColorSpace: DocumentColorSpace
  showUI: boolean
  showRulers: boolean
  showRemoteCursors: boolean
  /** Where the pointer is on the page, while it is over the canvas. */
  cursorCanvasX: number | null
  cursorCanvasY: number | null
  /** The path whose points are being edited. */
  nodeEditState: NodeEditState | null
  /** The layer whose name is being typed. */
  renameNodeId: string | null
  numberFieldFocused: boolean
  /** Said over the canvas for a moment, after an action. */
  actionToast: string | null
}

export type AppEditorState = EditorState & DocumentWindow

function newWindow(): DocumentWindow {
  return {
    ...{ variablesOpen: false, iconPickerOpen: false, renameSelectionOpen: false },
    ...{ activeRibbonTab: 'panels', panelMode: 'design', mobileDrawerSnap: 'closed' },
    preparation: null,
    autosaveEnabled: false,
    documentColorSpace: 'srgb',
    ...{ showUI: true, showRulers: true, showRemoteCursors: true },
    ...{ cursorCanvasX: null, cursorCanvasY: null },
    nodeEditState: null,
    renameNodeId: null,
    numberFieldFocused: false,
    actionToast: null
  }
}

/** The state of a document just opened on a page, set up as the person likes to work. */
export function createAppEditorState(pageId: string): AppEditorState {
  const { snapping, keepToolSelected, renameDuplicates } = appPreferences.value.editing
  return {
    ...createDefaultEditorState(pageId),
    ...newWindow(),
    // New pages and sections take their colors from the interface theme, as in Figma.
    theme: resolvedAppTheme.value,
    snappingPreferences: { ...snapping },
    defaultLayerProperties: storedDefaultProperties(),
    keepToolSelected,
    renameDuplicates
  }
}
