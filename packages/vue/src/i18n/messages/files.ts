import { params } from '@nanostores/i18n'

export const files = {
  importing: 'Importing…',
  newTab: 'New tab',
  closeTab: params('Close {name}'),
  unsavedChanges: 'Unsaved changes',
  saveBeforeClosing: params('“{name}” has unsaved changes. Save them?'),
  saveBeforeClosingDescription: 'If you don’t save, closing the document loses them.',
  discard: 'Don’t Save',
  saveAllBeforeClosing: params('{count} documents have unsaved changes'),
  saveAllBeforeClosingDescription:
    'Save them all, review each one, or discard every change before closing.',
  saveAll: 'Save All',
  reviewChanges: 'Review…',
  discardAll: 'Discard All',
  unsavedDocuments: 'Unsaved documents',
  notRespondingTitle: 'Kalka is not responding',
  notRespondingDescription: 'Close anyway? Changes you have not saved may be lost.',
  closeAnyway: 'Close Anyway',
  clipboardImageUnavailableWeb:
    'One image of the pasted design can’t load in the browser. The desktop app can bring it in.',
  clipboardImagesUnavailableWeb: params(
    '{count} images of the pasted design can’t load in the browser. The desktop app can bring them in.'
  ),
  clipboardImageFetchFailed:
    'Figma didn’t give Kalka one of the images. See if you can still open the file it comes from, then try again.',
  clipboardImagesFetchFailed: params(
    'Figma didn’t give Kalka {count} of the images. See if you can still open the file they come from, then try again.'
  ),
  recentFiles: 'Recent files',
  recentTab: 'Recent',
  homePlace: 'Home',
  dashboard: 'Dashboard',
  filesGroup: 'Files',
  accountAndSettings: 'Account and settings',
  openMenu: 'Open the menu',
  thisComputer: 'On this computer',
  localFiles: 'Local files',
  trashPlace: 'Trash',
  moveToTrash: 'Move to trash',
  movedToTrash: params('{name} is in the trash for 30 days.'),
  restoreFile: 'Restore',
  eraseFile: 'Delete for good',
  eraseFileConfirm: params('{name} will be erased for everyone. This cannot be undone.'),
  trashEmpty: 'The trash is empty. Deleted files wait here 30 days before they are erased.',
  trashedBy: params('Deleted by {name} on {date}'),
  trashedOn: params('Deleted on {date}'),
  erasedOn: params('Erased on {date}'),
  fileActions: params('Actions for {name}'),
  placesLabel: 'Places',
  collapseSidebar: 'Collapse sidebar',
  expandSidebar: 'Expand sidebar',
  continueFile: 'Continue',
  noRecentFiles: 'You haven’t opened a file yet',
  noRecentFilesDescription: 'What you open in the desktop app is listed here.',
  draftBadge: 'Draft',
  deleteDraft: 'Delete draft',
  duplicateFile: 'Duplicate',
  duplicateFolderUnsupported: 'A Kalka folder is duplicated with File › Duplicate once it is open.',
  draftDeleted: params('Draft “{name}” deleted.'),
  draftsNotKeptRecoveryOff:
    'Drafts stay only while their tab is open. Turn on recovery in Settings to keep them after a reload.',
  draftsNotKeptStorage:
    'Drafts stay only while their tab is open: this browser does not let Kalka keep them after a reload.',
  searchFiles: 'Search files…',
  newDesign: 'New design',
  noMatchingFiles: params('Nothing here is called “{query}”.'),
  saveAsPrompt: 'Save as:',
  browserFileAPINotSupported:
    'This browser can’t write to your files, so saving downloads a new copy each time.'
} as const
