import { params } from '@nanostores/i18n'

import { i18n } from '#vue/i18n/create'

export const editorMessageDefaults = {
  toolOptions: params('{tool} options'),
  removeGradientStop: 'Remove gradient stop',
  showUI: params('Show UI ({shortcut})'),
  previewing: 'Previewing',
  startPreview: params('Preview ({shortcut})'),
  resetPreview: 'Reset',
  leavePreview: params('Leave preview ({shortcut})'),
  openPreviewWindow: 'Open in a new window',
  startPreviewWindow: 'Preview in a new window',
  previewWindowBlocked:
    'The browser blocked the preview window. Allow pop-ups for this site, then try again.',
  previewWindowTitle: params('{name} (preview)'),
  workspaceLayout: 'Layout',
  toolbarPosition: 'Toolbar',
  edgeBottom: 'Bottom',
  edgeTop: 'Top',
  edgeLeft: 'Left',
  edgeRight: 'Right',
  leftPanel: 'Left panel',
  rightPanel: 'Right panel',
  panelDocked: 'Docked',
  panelFloating: 'Floating',
  panelHidden: 'Hidden',
  moveToolbar: 'Drag to move the toolbar',
  movePanel: 'Drag to move',
  dockPanel: 'Dock',
  floatPanel: 'Float',
  hidePanel: 'Hide',
  resizePanel: 'Drag to resize',
  resetLayout: 'Reset layout',
  islandsHint: params('{shortcut} brings back the full interface'),
  properties: 'Properties',
  leaveFullCanvas: params('Leave the full-screen canvas ({shortcut})'),
  keepPropertiesOpen: 'Keep the properties open'
} as const

export const editorMessages = i18n('editor', editorMessageDefaults)
