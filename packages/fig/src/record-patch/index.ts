import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'

import { readFigArchiveParts, writeFigArchive, type WriteFigArchiveInput } from '../archive'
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

/** What an archive already holds, so that what a patch adds to it takes no name twice. */
export interface FigArchiveRecordInfo {
  /** The GUID of the record at the root, written `session:local`. */
  documentId: string | null
  /** The records of every page, loaded or not, by their GUIDs. */
  recordIds: string[]
  imageHashes: string[]
  /** The index of the first new blob. */
  blobCount: number
  /** The first local id that is free for new records, in either of the sessions 0 and 1. */
  nextLocalId: number
  /** The artboards it has the code of, by their GUIDs. */
  writtenPageIds: string[]
}

/** What goes beside the records in a patched archive; `images` are those it does not hold yet. */
export type FigPatchedArchiveInput = Required<
  Pick<WriteFigArchiveInput, 'images' | 'metaJSON' | 'thumbnailPNG' | 'writtenPages'>
> & {
  /** The artboards whose code stays as the archive has it, such as those not loaded. */
  keptWrittenPageIds: readonly string[]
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

/** An archive as it was read: its records, how many blobs it has and the names of its images. */
type ReadArchive = Pick<FigArchiveRecordInfo, 'blobCount' | 'imageHashes' | 'writtenPageIds'> & {
  records: readonly NodeChange[]
}

export function figArchiveRecordInfo({ records, ...held }: ReadArchive): FigArchiveRecordInfo {
  const document = records.find(({ type }) => type === 'DOCUMENT')
  return {
    ...held,
    documentId: idOfGuid(document?.guid) ?? null,
    recordIds: records.flatMap(({ guid }) => idOfGuid(guid) ?? []),
    nextLocalId: highestLocalId(records) + 1
  }
}

/** An archive kept as bytes, of which each call decodes no more than it needs. */
export class EncodedFigArchive {
  constructor(private readonly bytes: ArrayBuffer) {}

  /** `figComponentUsePages` for this archive. */
  componentPages(componentIds: readonly string[]): string[] {
    const { schemaDeflated, dataRaw } = readFigArchiveParts(this.bytes)
    return figComponentUsePages(readRecordUses(schemaDeflated, dataRaw), componentIds)
  }

  /** The archive with some records replaced, in its own schema and with its other images. */
  patched(
    patch: FigRecordPatch,
    { keptWrittenPageIds, ...beside }: FigPatchedArchiveInput
  ): Uint8Array {
    const { schemaDeflated, dataRaw, figKiwiVersion, images, writtenPages } = readFigArchiveParts(
      this.bytes
    )
    const kept = writtenPages.filter(({ id }) => keptWrittenPageIds.includes(id))
    const held = images.map(([hash, data]) => ({ name: `images/${hash}`, data }))
    const names = new Set(held.map(({ name }) => name))
    const added = beside.images.filter(({ name }) => !names.has(name))
    const kiwiData = patchFigMessage(schemaDeflated, dataRaw, patch)
    return writeFigArchive({
      ...beside,
      images: [...held, ...added],
      writtenPages: [...beside.writtenPages, ...kept],
      schemaDeflated,
      kiwiData,
      figKiwiVersion
    })
  }
}
