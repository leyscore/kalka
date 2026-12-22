/** Changing a name abandons the data people already have under the old one. */
export const APP_DATABASE_NAMES = {
  chats: 'kalka-chats',
  credentials: 'kalka-credentials',
  libraries: 'kalka-libraries',
  localCanvas: 'kalka-cloud-local',
  outbox: 'kalka-cloud-outbox',
  recovery: 'kalka-recovery',
  versions: 'kalka-versions',
  diagnostics: 'kalka-diagnostics',
  /** Artboard thumbnails by what they draw, so a page opened again shows at once. */
  thumbnails: 'kalka-thumbnails',
  /** What the browser painted for each artboard, replayed without a document. */
  displayLists: 'kalka-display-lists',
  /** One picture of each recent document's first view, shown while the file is read. */
  documentPreviews: 'kalka-document-previews',
  /** Holds one test Blob for a moment, as some browsers refuse to store them. */
  blobProbe: 'kalka-blob-probe'
} as const
