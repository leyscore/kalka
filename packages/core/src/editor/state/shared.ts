import { DEFAULT_SNAPPING_PREFERENCES } from '#core/editor/preferences'
import type { EditorSharedState } from '#core/editor/types'

/** What the panes of a new document share; whatever else they can is off until it is set. */
export const createDefaultEditorSharedState = (): EditorSharedState => ({
  documentName: 'Untitled',
  sceneVersion: 0,
  canvasVersion: 0,
  activeTool: 'SELECT',
  showPixelGrid: true,
  snappingPreferences: { ...DEFAULT_SNAPPING_PREFERENCES },
  designIssues: null,
  codeFocusNodeId: null,
  presenceCursors: []
})
