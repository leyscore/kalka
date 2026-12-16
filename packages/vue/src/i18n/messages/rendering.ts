import { i18n } from '#vue/i18n/create'

export const renderingMessageDefaults = {
  settingsTitle: 'Rendering',
  settingsDescription: 'Choose how Kalka presents large canvases.',
  documentPageColor: "Page's own background",
  documentPageColorDescription:
    "Show the background color saved in each page behind the artboards, instead of Kalka's canvas.",
  instantPreviews: 'Instant previews',
  instantPreviewsDescription:
    'Draw zoomed-out artboards from what the browser painted, and show a document you opened before while it loads. Desktop app only.'
} as const

export const renderingMessages = i18n('rendering', renderingMessageDefaults)
