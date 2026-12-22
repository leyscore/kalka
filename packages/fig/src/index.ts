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
export { figCheckpointRecords } from './document/checkpoint-records'
export {
  compressFigDataSync,
  KALKA_ARCHIVE_PREFIX,
  parseFigBuffer,
  renameFigArchive,
  writeFigArchive,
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
  figArchiveComponentUsePages,
  figArchiveRecordInfo,
  figComponentUsePages,
  patchFigArchive,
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

import {
  FIG_KIWI_DEFAULT_VERSION,
  buildFigKiwi,
  decompressFigKiwiData,
  parseFigKiwiChunks
} from '@kalka/kiwi/fig/container'

export interface FigDocumentSource {
  readonly bytes?: Uint8Array
  readonly fileName?: string
}

export interface FigDocument<Graph = unknown> {
  readonly graph: Graph
  readonly source?: FigDocumentSource
}

export interface ReadFigOptions {
  readonly preserveRawMetadata?: boolean
}

export interface WriteFigOptions {
  readonly source?: FigDocumentSource
}

export interface FigContainerDocument {
  readonly schemaDeflated: Uint8Array
  readonly dataRaw: Uint8Array
  readonly source?: FigDocumentSource
}

export interface ReadFigContainerOptions {
  readonly fileName?: string
}

export interface WriteFigContainerOptions {
  readonly version?: number
}

export const FIG_PACKAGE_STATUS = 'document-reader' as const

export function readFigContainer(
  bytes: Uint8Array,
  options: ReadFigContainerOptions = {}
): FigContainerDocument {
  const chunks = parseFigKiwiChunks(bytes)
  if (!chunks) throw new Error('Invalid fig-kiwi container')
  const [schemaDeflated, dataDeflated] = chunks
  return {
    schemaDeflated,
    dataRaw: decompressFigKiwiData(dataDeflated),
    source: { bytes, fileName: options.fileName }
  }
}

export function writeFigContainer(
  document: FigContainerDocument,
  options: WriteFigContainerOptions = {}
): Uint8Array {
  return buildFigKiwi(
    document.schemaDeflated,
    document.dataRaw,
    options.version ?? FIG_KIWI_DEFAULT_VERSION
  )
}
