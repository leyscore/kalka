import { deflateSync } from 'fflate'
import { decompress as decompressZstd } from 'fzstd'

import { plainBytes } from '../schema-runtime'
import { inflateFigData } from './inflate'
import { isZstdCompressed } from './protocol'

/** The format version Kalka writes, which current Figma files have too. */
export const FIG_KIWI_DEFAULT_VERSION = 101

/**
 * A `fig-kiwi` container: this mark, a version, then chunks that each follow their length. All
 * numbers are little-endian 32-bit integers. The first chunk is the deflated schema, the second
 * the compressed message, and old raw files can add their thumbnail.
 */
const MAGIC = new TextEncoder().encode('fig-kiwi')
const WORD = 4
const CHUNKS_START = MAGIC.length + WORD

function viewOf(data: Uint8Array): DataView {
  return new DataView(data.buffer, data.byteOffset, data.byteLength)
}

export interface FigKiwiContainer {
  version: number
  /** Views of the container's bytes, at least the schema and the message. */
  chunks: [schema: Uint8Array, message: Uint8Array, ...rest: Uint8Array[]]
}

/** Splits a container, or returns null for data that is none; throws when it is cut short. */
export function openFigKiwi(file: Uint8Array): FigKiwiContainer | null {
  const data = plainBytes(file)
  if (data.length < CHUNKS_START || MAGIC.some((byte, index) => data[index] !== byte)) return null
  const view = viewOf(data)
  const chunks: Uint8Array[] = []
  let start = CHUNKS_START
  // Fewer bytes than a length after the last chunk are padding.
  while (start + WORD <= data.length) {
    const size = view.getUint32(start, true)
    const left = data.length - start - WORD
    if (size > left)
      throw new Error(
        `Corrupted .fig file: chunk at offset ${start} declares length ${size} but only ${left} bytes remain`
      )
    chunks.push(data.subarray(start + WORD, start + WORD + size))
    start += WORD + size
  }
  const [schema, message, ...rest] = chunks as Array<Uint8Array | undefined>
  if (!schema || !message) return null
  return {
    version: view.getUint32(MAGIC.length, true),
    chunks: [schema, message, ...(rest as Uint8Array[])]
  }
}

/** A container's chunks as copies, still compressed, or null for data that is no container. */
export function parseFigKiwiChunks(data: Uint8Array): Uint8Array[] | null {
  return openFigKiwi(data)?.chunks.map((chunk) => chunk.slice()) ?? null
}

/** Bun's own Zstandard, which the command line and the tests run on; browsers have none. */
interface NativeZstd {
  zstdCompressSync?: (data: Uint8Array) => Uint8Array
  zstdDecompressSync?: (data: Uint8Array) => Uint8Array
}

function nativeZstd(): NativeZstd {
  return (globalThis as { Bun?: NativeZstd }).Bun ?? {}
}

/** Decompresses a chunk, which newer files write as Zstandard and older ones as DEFLATE. */
export function decompressFigKiwiData(chunk: Uint8Array): Uint8Array {
  if (isZstdCompressed(chunk))
    return plainBytes(nativeZstd().zstdDecompressSync?.(chunk) ?? decompressZstd(chunk))
  try {
    return inflateFigData(chunk)
  } catch (cause) {
    throw new Error('Failed to decompress fig-kiwi data', { cause })
  }
}

/** The same as a promise, which `@kalka/fig` takes. */
// oxlint-disable-next-line kalka/no-useless-pass-through-wrappers
export async function decompressFigKiwiDataAsync(chunk: Uint8Array): Promise<Uint8Array> {
  return decompressFigKiwiData(chunk)
}

/** Puts a deflated schema and an encoded message in a container, compressing the message. */
export function buildFigKiwi(
  schemaDeflated: Uint8Array,
  message: Uint8Array,
  version = FIG_KIWI_DEFAULT_VERSION
): Uint8Array {
  const chunks = [schemaDeflated, nativeZstd().zstdCompressSync?.(message) ?? deflateSync(message)]
  const size = chunks.reduce((total, chunk) => total + WORD + chunk.length, CHUNKS_START)
  const container = new Uint8Array(size)
  const view = viewOf(container)
  container.set(MAGIC)
  view.setUint32(MAGIC.length, version, true)
  let start = CHUNKS_START
  for (const chunk of chunks) {
    view.setUint32(start, chunk.length, true)
    container.set(chunk, start + WORD)
    start += WORD + chunk.length
  }
  return container
}
