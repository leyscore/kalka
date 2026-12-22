import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { writeFigArchive } from '#fig/archive'
import { deflateSync } from 'fflate'

import {
  createNodeChangesMessage,
  encodeMessage,
  getSchemaBytes,
  initCodec,
  type NodeChange
} from '@kalka/kiwi/fig/codec'

import { FIXTURES } from './paths'

export { FIXTURES }

export const readFixtureBytes = (name: string): Uint8Array => readFileSync(join(FIXTURES, name))

/** A fixture in a buffer that holds nothing else, as the readers take a file. */
export const readFixtureArrayBuffer = (name: string): ArrayBuffer =>
  Uint8Array.from(readFixtureBytes(name)).buffer

/** A `.fig` archive of `records` and the `blobs` they name, as a file read from disk gives it. */
export async function figArchiveOf(
  records: NodeChange[],
  blobs: Uint8Array[] = []
): Promise<ArrayBuffer> {
  await initCodec()
  const message = createNodeChangesMessage(0, 0, records)
  if (blobs.length > 0) message.blobs = blobs.map((bytes) => ({ bytes }))
  const archive = writeFigArchive({
    schemaDeflated: deflateSync(getSchemaBytes()),
    kiwiData: encodeMessage(message),
    thumbnailPNG: new Uint8Array(),
    metaJSON: '{}'
  })
  return new Uint8Array(archive).buffer
}
