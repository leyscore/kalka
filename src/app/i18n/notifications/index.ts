import { createI18n, params, type ComponentsJSON } from '@nanostores/i18n'
import { useStore } from '@nanostores/vue'

import { locale, LOCALE_DIR_NAMES, type Locale } from '@kalka/vue'

export const notificationMessageDefaults = {
  chatInitializationFailed: params('Could not initialize chat: {error}'),
  linkCopied: 'Link copied to clipboard.',
  clipboardMissingDesignData: 'Clipboard does not contain design data.',
  clipboardAccessBlocked: 'Clipboard access is blocked in this browser context.',
  nothingToPaste: 'The clipboard holds nothing Kalka can paste.',
  noClosedTab: 'No closed tab to reopen.',
  reopenClosedTabFailed: 'Could not reopen the closed tab: its file or draft is gone.',
  copiedAs: params('Copied as {format}.'),
  copiedProperties: 'Copied properties.',
  thumbnailSet: params('“{name}” is now the file’s thumbnail.'),
  thumbnailRestored: 'The file’s thumbnail is the default again.',
  thumbnailNeedsFrame: 'Select one frame, section or component at the top of a page.',
  tokensLeftOut: params('Left out of the stylesheet: {names}.'),
  designTokensLeftOut: params('Left out of the design tokens: {names}.'),
  designTokensImported: params('Imported {count} design tokens.'),
  nodeID: 'node ID',
  nodeIDs: 'node IDs',
  xPath: 'XPath',
  xPaths: 'XPaths',
  pngClipboardUnavailable: 'PNG clipboard export is not available in this browser.',
  openFileFailed: params('Could not open “{name}”: {error}'),
  fileChangedOutside: params(
    '“{name}” was changed by another app. Your unsaved edits are kept; saving replaces that version.'
  ),
  reloadFromDisk: 'Reload from disk',
  folderNotEmpty: params(
    '“{name}” already holds other files. Choose an empty folder, or a Kalka folder to replace.'
  ),
  autosaveFailed: params(
    'Could not autosave “{name}”: {error}. Your latest changes are not in the file yet.'
  ),
  documentTooLarge: params(
    '“{name}” is too large to be written whole. Keep it in the .fig file it was opened from, where saving works.'
  ),
  folderHoldsOtherFiles: params(
    '“{name}” already holds other files. Save the document under a new folder name.'
  ),
  importedDOMCSS: 'Imported DOM/CSS document.',
  importDOMCSSFailed: params('Could not import DOM/CSS: {error}'),
  openDOMCSSFailed: params('Could not open DOM/CSS file: {error}'),
  importedClaudeDesign: params('Imported the Claude Design project: {count} artboards.'),
  importClaudeDesignFailed: params('Could not import the Claude Design project: {error}'),
  claudeDesignMissingUploads: params(
    'Imported the Claude Design project, but {count} images or fonts were not in the export.'
  ),
  figmaLosses: params('Figma will not show {features}. Kalka keeps them in the file.'),
  vectorizeCredentialRequired: params('Add a {provider} API key in Settings → Media.'),
  vectorizeImageMissing: 'Image data is missing for this layer.',
  vectorizingImage: 'Vectorizing image…',
  imageConvertedToVectors: 'Image converted to vectors.',
  vectorizeCredentialFailed: params('{error}. Update it in Settings → Media.'),
  vectorizeFailed: params('{provider} could not vectorize this image: {error}'),
  modelDrawing: params('{model} is drawing…'),
  svgGenerated: 'SVG added to the canvas.',
  imageGenerated: 'Image added to the canvas.',
  removingBackground: 'Removing the background…',
  enlargingImage: 'Enlarging the image…',
  imageRetouched: params('“{layer}” has its new image.'),
  imageRetouchFailed: params('The image could not be changed: {error}'),
  modelDrawFailed: params('{model} could not draw this: {error}'),
  operationFailed: params('Operation failed: {error}'),
  storageConnected: 'Connected. Storage namespace is ready.',
  storageConnectionFailed: params('Could not connect to storage: {error}'),
  deepLinkLocateFile: params('Locate “{file}” to follow this link.'),
  deepLinkPickerDismissed: 'Link cancelled: no file was chosen.',
  deepLinkCancelled: params('Link cancelled: expected a file ending in “{file}”.'),
  deepLinkNodeNotFound: params('Node “{node}” was not found in “{file}”.'),
  openQueuedFilesFailed: params('Could not open the files handed to Kalka: {error}'),
  selectionLinkCopied: 'Link to the selection copied.',
  selectionLinkUnavailable:
    'Share this file on a server, or save it in the desktop app, to link to its layers.',
  eyedropperUnavailable: 'The eyedropper needs Chrome, Edge or the desktop app.',
  noFramesToExport: 'This file has no frame to export.',
  framesPDFExportFailed: 'Could not export the frames to PDF.',
  revertNothingSaved: 'This file has not been saved yet, so there is nothing to revert to.',
  revertConfirm: params('Revert “{name}” to its saved version? Your unsaved changes will be lost.'),
  undo: 'Undo',
  responsiveAddedTitle: 'Tablet and phone versions added',
  responsiveAdded: params(
    '“{name}” now has a tablet and a phone version beside it, each still yours to edit.'
  ),
  responsiveAddedMany: params(
    '{count} screens now have a tablet and a phone version beside them, each still yours to edit.'
  ),
  screensLinkedTitle: 'Prototype ready',
  screensLinked: params(
    '{count} buttons and links now lead to other screens. Try them in Preview.'
  ),
  screensLinkedNone: 'No button or link names another screen yet, so there is nothing to link.',
  responsiveAndPrototypeTitle: 'Responsive versions and prototype ready',
  flowStarted: 'A flow now starts at the home screen, so Preview plays from there.',
  openFlowMap: 'See the flow map',
  makeDesignSystem: 'Make design system',
  makeDesignSystemOfferTitle: params('Make the design system of “{site}”?'),
  makeDesignSystemOffer:
    'Its colors, type, spacing, corner radii and components become variables and components on a new System page.',
  designSystemCreatedTitle: 'Design system ready',
  designSystemCreated: params(
    '{colors} colors, {sizes} text sizes and {components} components are on the System page, and the site now uses them.'
  ),
  designSystemEmpty: 'There is nothing here to make a design system from.',
  designSystemUse: 'Use for new designs',
  designSystemUsed: 'Agents now design with this system.',
  notificationsUnread: params('Notifications, {count} unread'),
  notificationsEmpty: 'Nothing yet. Notifications wait here once they leave the canvas.',
  notificationsClear: 'Clear all',
  designSystemRule: params(
    'Use the {name} design system on the “{page}” page: colors, fonts, text sizes, spacing and corner radii come from its variables, and buttons, fields and cards are its components.'
  ),
  systemPageName: 'System',
  systemPageSubtitle:
    'Made from the layers: every value below is a variable or a style, and the components are used on the site.',
  systemPageColors: 'Colors',
  systemPageTypeSizes: 'Text sizes',
  systemPageFonts: 'Fonts',
  systemPageSpacing: 'Spacing',
  systemPageRadius: 'Corner radius',
  systemPageShadows: 'Shadows',
  systemPageComponents: 'Components',
  systemPageSample: 'The quick brown fox jumps over the lazy dog'
} as const

type Translations = { default: Record<string, string> }

/** The app's own notices, in the language of the rest of the interface. */
const notices = createI18n<Locale, 'en'>(locale, {
  baseLocale: 'en',
  async get(code): Promise<ComponentsJSON> {
    if (code === 'en') return {}
    const file: Translations = await import(`./locales/${LOCALE_DIR_NAMES[code]}.json`)
    return { notifications: file.default }
  }
})

export const notificationMessages = notices('notifications', notificationMessageDefaults)

export const useNotificationMessages = () => useStore(notificationMessages)
