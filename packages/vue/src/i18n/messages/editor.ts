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
  previewWindowTitle: params('{name} (preview)')
} as const

export const editorMessages = i18n('editor', editorMessageDefaults)
