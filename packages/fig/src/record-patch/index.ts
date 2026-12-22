import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'

import { readFigArchiveParts, writeFigArchive, type FigImageEntry } from '../archive'
import { figComponentUsePages } from './component-pages'
import { idOfGuid, type FigRecordPatch } from './merge'
import { patchFigMessage, readRecordUses } from './message'

export { figComponentUsePages } from './component-pages'
export {
  entryPathKey,
  type FigEntryListPatch,
  type FigEntryPatch,
  type FigRecordFieldPatch
} from './fields'
export { patchFigRecords, type FigRecordPatch } from './merge'

/** Archive facts a patch is built against: where new blob indices and new GUIDs start. */
export interface FigArchiveRecordInfo {
  /** Record identities on every page, including pages not materialized in the graph. */
  recordIds: string[]
  blobCount: number
  /** Above every local ID the archive uses with session 0 or 1, the sessions new GUIDs take. */
  nextLocalId: number
  imageHashes: string[]
  /** The document record's GUID, as `session:local`. */
  documentId: string | null
}

export interface FigPatchedArchiveInput {
  thumbnailPNG: Uint8Array
  metaJSON: string
  /** Images the archive does not hold yet. */
  images: FigImageEntry[]
}

function isGUID(value: object): value is GUID {
  const { sessionID, localID } = value as Partial<GUID>
  return typeof sessionID === 'number' && typeof localID === 'number'
}

/**
 * The highest local ID the records use with session 0 or 1: their own, and those of the records
 * they refer to, whichever field names them.
 */
function highestLocalId(records: readonly NodeChange[]): number {
  let highest = 0
  const look = (value: unknown) => {
    if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return
    if (Array.isArray(value)) value.forEach(look)
    else {
      if (isGUID(value) && value.sessionID <= 1) highest = Math.max(highest, value.localID)
      Object.values(value).forEach(look)
    }
  }
  look(records)
  return highest
}

export function figArchiveRecordInfo(archive: {
  records: readonly NodeChange[]
  blobCount: number
  imageHashes: readonly string[]
}): FigArchiveRecordInfo {
  const { records, blobCount, imageHashes } = archive
  const root = records.find(({ type }) => type === 'DOCUMENT')
  return {
    recordIds: records.flatMap(({ guid }) => idOfGuid(guid) ?? []),
    blobCount,
    nextLocalId: highestLocalId(records) + 1,
    imageHashes: [...imageHashes],
    documentId: idOfGuid(root?.guid) ?? null
  }
}

/** Write the archive with the patch applied, in the archive's own schema. */
export function patchFigArchive(
  bytes: ArrayBuffer,
  patch: FigRecordPatch,
  input: FigPatchedArchiveInput
): Uint8Array {
  const { schemaDeflated, dataRaw, figKiwiVersion, images } = readFigArchiveParts(bytes)
  const kept = images.map(([hash, data]) => ({ name: `images/${hash}`, data }))
  const keptNames = new Set(kept.map(({ name }) => name))
  return writeFigArchive({
    schemaDeflated,
    kiwiData: patchFigMessage(schemaDeflated, dataRaw, patch),
    thumbnailPNG: input.thumbnailPNG,
    metaJSON: input.metaJSON,
    images: [...kept, ...input.images.filter(({ name }) => !keptNames.has(name))],
    figKiwiVersion
  })
}

/** `figComponentUsePages` over an encoded archive, reading only what it needs of each record. */
export function figArchiveComponentUsePages(
  bytes: ArrayBuffer,
  componentIds: readonly string[]
): string[] {
  const { schemaDeflated, dataRaw } = readFigArchiveParts(bytes)
  return figComponentUsePages(readRecordUses(schemaDeflated, dataRaw), componentIds)
}
