export { readFigFile, parseFigFile, type ParseFigFileOptions } from './read'
export { exportFigFile } from './write'
export { figThumbnail, findFigThumbnailPageId } from './thumbnail'
export { DocumentTooLargeError } from '#core/kiwi/fig/session/memory-guard'
export {
  isReaderPagePending as isFigPagePending,
  populateFigPage,
  populateAllFigPages,
  readerDiagnostics
} from '#core/kiwi/fig/session/document-state'
