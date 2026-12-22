import { inflateSync } from 'fflate'

import type { Size } from '@kalka/scene-graph/primitives'

/** A file read a range of bytes at a time, such as one in remote storage. */
export interface FigRangeReader {
  readonly size: number
  read(start: number, endExclusive: number): Promise<Uint8Array>
}

/** The most of a file to hold for its thumbnail; a file that needs more has none. */
export type FigThumbnailLimits = {
  /** The archive's directory, which lists its entries. */
  maxTailBytes?: number
  maxCompressedBytes?: number
  maxOutputBytes?: number
}

const MEBIBYTE = 1024 * 1024

/** An archive ends with this record, then a comment of up to 65,535 bytes. */
const ARCHIVE_END = { signature: 0x06054b50, length: 22, longestComment: 0xffff }
/** The directory's record of one entry, before the entry's name. */
const LISTING = { signature: 0x02014b50, length: 46 }
/** What precedes an entry's own bytes, before its name. */
const ENTRY_HEADER = { signature: 0x04034b50, length: 30 }

const STORED = 0
const DEFLATED = 8

const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** The signature, the first chunk's length and name, then the picture's width and height. */
const PNG_SIZE_END = 24

interface ArchiveEntry {
  method: number
  packedLength: number
  length: number
  /** Where the entry's header starts in the archive. */
  start: number
}

function dataView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

export function hasPNGSignature(bytes: Uint8Array): boolean {
  return PNG_START.every((expected, at) => expected === bytes[at])
}

/** A PNG's size in pixels, which its first chunk holds; null for bytes that are not a PNG. */
export function pngSize(bytes: Uint8Array): Size | null {
  if (bytes.byteLength < PNG_SIZE_END || !hasPNGSignature(bytes)) return null
  const fields = dataView(bytes)
  return { width: fields.getUint32(16), height: fields.getUint32(20) }
}

/** Whether a thumbnail shows anything: a file saved without one holds a single pixel. */
function isPicture(png: Uint8Array): boolean {
  const size = pngSize(png)
  return !!size && Math.min(size.width, size.height) > 1
}

function limitOr(limit: number | undefined, fallback: number): number {
  return limit !== undefined && limit > 0 && limit < Infinity ? limit : fallback
}

/** The bytes of the archive's directory, taken from the end already read when they are in it. */
async function readDirectory(
  reader: FigRangeReader,
  maxLength: number
): Promise<Uint8Array | null> {
  const longestEnd = ARCHIVE_END.length + ARCHIVE_END.longestComment
  const tailStart = Math.max(reader.size - longestEnd, 0)
  const tail = await reader.read(tailStart, reader.size)
  const fields = dataView(tail)
  let end = tail.byteLength - ARCHIVE_END.length
  while (end >= 0 && fields.getUint32(end, true) !== ARCHIVE_END.signature) end--
  if (end < 0) return null

  const length = fields.getUint32(end + 12, true)
  const start = fields.getUint32(end + 16, true)
  if (length > maxLength || start + length > reader.size) return null
  if (start < tailStart) return reader.read(start, start + length)
  return tail.subarray(start - tailStart, start - tailStart + length)
}

/** The entry a directory lists under `name`, unless a record before it is not a listing. */
function findListed(directory: Uint8Array, name: string): ArchiveEntry | null {
  const fields = dataView(directory)
  const text = new TextDecoder()
  let at = 0
  while (at + LISTING.length <= directory.byteLength) {
    if (fields.getUint32(at, true) !== LISTING.signature) return null
    const nameStart = at + LISTING.length
    const nameEnd = nameStart + fields.getUint16(at + 28, true)
    const extraLength = fields.getUint16(at + 30, true)
    const commentLength = fields.getUint16(at + 32, true)
    const next = nameEnd + extraLength + commentLength
    if (next > directory.byteLength) return null
    if (text.decode(directory.subarray(nameStart, nameEnd)) === name)
      return {
        method: fields.getUint16(at + 10, true),
        packedLength: fields.getUint32(at + 20, true),
        length: fields.getUint32(at + 24, true),
        start: fields.getUint32(at + 42, true)
      }
    at = next
  }
  return null
}

/** An entry's bytes as the archive packs them; its header can name it at another length. */
async function readPacked(
  reader: FigRangeReader,
  { start, packedLength }: ArchiveEntry
): Promise<Uint8Array | null> {
  const headerEnd = start + ENTRY_HEADER.length
  const header = await reader.read(start, Math.min(headerEnd, reader.size))
  if (header.byteLength < ENTRY_HEADER.length) return null
  const fields = dataView(header)
  if (fields.getUint32(0, true) !== ENTRY_HEADER.signature) return null
  const packedStart = headerEnd + fields.getUint16(26, true) + fields.getUint16(28, true)
  const packedEnd = packedStart + packedLength
  return packedEnd > reader.size ? null : reader.read(packedStart, packedEnd)
}

/** An entry's bytes, or null when they do not unpack to the length the directory gives. */
function unpack(packed: Uint8Array, { method, length }: ArchiveEntry): Uint8Array | null {
  let bytes: Uint8Array | null = null
  if (method === STORED) bytes = packed
  else if (method === DEFLATED) {
    try {
      // One byte more than expected, so data that unpacks to more is seen to.
      bytes = inflateSync(packed, { out: new Uint8Array(length + 1) })
    } catch {
      return null
    }
  }
  return bytes?.byteLength === length ? bytes : null
}

/**
 * The `thumbnail.png` Figma puts in a `.fig`, read from a file in remote storage by a few small
 * ranges: the end of the archive, which lists what is in it, then the picture alone. Null when
 * the file has none, or none within `limits`.
 */
export async function extractFigThumbnailFromReader(
  reader: FigRangeReader,
  limits: FigThumbnailLimits = {}
): Promise<Uint8Array | null> {
  if (!Number.isSafeInteger(reader.size) || reader.size < ARCHIVE_END.length) return null
  const directory = await readDirectory(reader, limitOr(limits.maxTailBytes, 4 * MEBIBYTE))
  if (!directory) return null
  const entry = findListed(directory, 'thumbnail.png')
  if (!entry || entry.packedLength > limitOr(limits.maxCompressedBytes, 8 * MEBIBYTE)) return null
  if (entry.length > limitOr(limits.maxOutputBytes, 16 * MEBIBYTE)) return null

  const packed = await readPacked(reader, entry)
  const png = packed && unpack(packed, entry)
  return png && isPicture(png) ? png : null
}
