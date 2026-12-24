import { panelAppearanceMessages } from './panels/appearance'
import { panelAssetMessages } from './panels/assets'
import { panelDocumentMessages } from './panels/document'
import { panelLayoutMessages } from './panels/layout'
import { panelPageElementMessages } from './panels/page-elements'

/** The panels' messages, one domain kept in files by the part of the panels they belong to. */
export const panels = {
  ...panelDocumentMessages,
  ...panelAssetMessages,
  ...panelLayoutMessages,
  ...panelAppearanceMessages,
  ...panelPageElementMessages
} as const
