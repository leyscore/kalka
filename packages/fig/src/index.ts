export { FIG_CANVAS_COMMENT } from './older-blurs'
export { figmaLosses, type FigmaLoss, type FigmaLossKind } from './document/figma-losses'
export { materializeFigFragment, type FragmentMaterializationOptions } from './document/fragment'
export type {
  DocumentAssemblyOptions,
  FigSessionCheckpoint,
  FigSessionResume
} from './document/assembly'
export { materializeDocument, materializeFigArchive } from './document/materialize'
export { createFigDocumentSession, type FigDocumentSession } from './document/session'
export type { DocumentPage } from './document/read'
export {
  openPlainLayers,
  type PlainLayerGroup,
  type PlainLayers,
  type PlainLayerSource
} from './document/plain-layers'
export { writtenPagesOf, type WrittenPage } from './written-pages'
export { figCheckpointRecords } from './document/checkpoint-records'
export {
  KALKA_ARCHIVE_PREFIX,
  parseFigBuffer,
  renameFigArchive,
  writeFigArchive,
  writtenPagesEntries,
  type FigImageEntry,
  type FigParseResult,
  type WriteFigArchiveInput
} from './archive'
export {
  figArchiveMetaJSON,
  FigArchiveMetaSchema,
  readFigArchiveMeta,
  type FigArchiveMeta,
  type FigArchiveMetaJSON
} from './archive-meta'
export {
  figArchiveRecordInfo,
  figComponentUsePages,
  EncodedFigArchive,
  patchFigRecords,
  type FigArchiveRecordInfo,
  type FigPatchedArchiveInput,
  entryPathKey,
  type FigEntryListPatch,
  type FigEntryPatch,
  type FigRecordFieldPatch,
  type FigRecordPatch
} from './record-patch'
export {
  extractFigThumbnailFromReader,
  pngSize,
  type FigRangeReader,
  type FigThumbnailLimits
} from './thumbnail'
export {
  effectiveFigmaRawNodeFields,
  effectiveFigmaSourcePayload,
  readEffectiveFigmaRawField,
  staleFigmaRawFields
} from './source-metadata'
export { readFigContainer, writeFigContainer, type FigContainerDocument } from './container'
