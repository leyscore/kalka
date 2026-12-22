import { compileSchema, decodeBinarySchema, type HeaderFields } from '../schema-runtime'
import { decodeCompactedHeaders, type FigRecordBytes } from './compact-headers'
import { decompressFigKiwiData, openFigKiwi } from './container'
import { inflateFigData } from './inflate'
import { extractFigPageManifest, type FigPageManifestEntry } from './page-manifest'
import type { FigmaMessage, NodeChange, PluginData, PluginRelaunchData } from './records'

export type { NodeChange } from './records'
export type { FigRecordBytes } from './compact-headers'

/** The entries without repeats, the same array when it has none. */
function withoutRepeats<Entry>(entries: Entry[], identity: (entry: Entry) => string): Entry[] {
  if (entries.length < 2) return entries
  const unique = new Map(entries.map((entry) => [identity(entry), entry]))
  return unique.size === entries.length ? entries : [...unique.values()]
}

const pluginDataIdentity = ({ pluginID, key, value }: PluginData) =>
  [pluginID, key, value].join('\0')

const relaunchIdentity = ({ pluginID, command, message, isDeleted }: PluginRelaunchData) =>
  [pluginID, command, message, isDeleted].join('\0')

/**
 * Drops the repeated plugin entries of each record: some files hold millions of them, few of
 * them distinct. Entries repeat only when every part is equal, since a plugin can keep several
 * values under one key.
 */
export function deduplicateNodeChangePluginData(records: Iterable<NodeChange>): void {
  for (const record of records) {
    const { pluginData, pluginRelaunchData } = record
    if (pluginData) record.pluginData = withoutRepeats(pluginData, pluginDataIdentity)
    if (pluginRelaunchData)
      record.pluginRelaunchData = withoutRepeats(pluginRelaunchData, relaunchIdentity)
  }
}

export interface FigKiwiPayload {
  version: number
  /** The file's own schema, still deflated. */
  schemaDeflated: Uint8Array
  /** The message, decompressed. */
  dataRaw: Uint8Array
}

/** Opens a container and decompresses its message; null for data that is no container. */
export function parseFigKiwiContainer(data: Uint8Array): FigKiwiPayload | null {
  const container = openFigKiwi(data)
  if (!container) return null
  const { version, chunks } = container
  // The schema is kept for as long as the document, so it is copied out of the file's bytes.
  return { version, schemaDeflated: chunks[0].slice(), dataRaw: decompressFigKiwiData(chunks[1]) }
}

export interface FigKiwiDecodeResult {
  figKiwiVersion: number
  /** The file's own schema, deflated, to write the document back in. */
  figSchemaDeflated: Uint8Array
  nodeChanges: NodeChange[]
  blobs: Uint8Array[]
  /** The records as bytes, when they were decoded as headers through the engine. */
  records?: FigRecordBytes
}

export interface FigKiwiDecodeOptions {
  /** Told the pages of the file before its records are decoded, which takes longer. */
  onPages?: (pages: FigPageManifestEntry[]) => void
  /** The record types decoded as headers, with the fields to keep; the rest stay as bytes. */
  headers?: HeaderFields
}

/** Decodes the canvas of a `.fig` file; `@kalka/fig` reads the archive around it. */
export function decodeFigKiwiCanvas(
  data: Uint8Array,
  { onPages, headers }: FigKiwiDecodeOptions = {}
): FigKiwiDecodeResult {
  const payload = parseFigKiwiContainer(data)
  if (!payload) throw new Error('Invalid fig-kiwi container')
  const { version, schemaDeflated, dataRaw } = payload
  const schemaBytes = inflateFigData(schemaDeflated)
  const schema = decodeBinarySchema(schemaBytes)

  if (onPages) {
    try {
      const pages = extractFigPageManifest(schema, dataRaw, schemaBytes)
      if (pages.length > 0) onPages(pages)
    } catch (error) {
      console.warn('Could not list the pages of a .fig file before decoding it:', error)
    }
  }

  const codec = compileSchema(schema, headers)
  const compacted = headers && decodeCompactedHeaders(schema, schemaBytes, dataRaw, headers, codec)
  const { nodeChanges, blobs = [] } =
    compacted?.message ??
    (codec.decodeMessage?.(dataRaw) as Partial<FigmaMessage> | undefined) ??
    {}
  if (!nodeChanges?.length) throw new Error('No nodes found in .fig file')
  deduplicateNodeChangePluginData(nodeChanges)

  return {
    figKiwiVersion: version,
    figSchemaDeflated: schemaDeflated,
    nodeChanges,
    blobs: blobs.map((blob) => blob.bytes),
    records: compacted?.records
  }
}
