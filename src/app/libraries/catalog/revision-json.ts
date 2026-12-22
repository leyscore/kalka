import { fromUint8Array, toUint8Array } from 'js-base64'
import * as v from 'valibot'

import {
  deserializeLibraryRevision,
  MAX_LIBRARY_REVISION_BYTES,
  SerializedLibraryRevisionSchema,
  serializeLibraryRevision,
  StoredLibraryLatestManifestSchema,
  type ComponentLibraryRevision,
  type LibrarySummary,
  type StoredLibraryLatestManifest
} from '@kalka/core/library'

/**
 * The files of a shared library, as JSON. Published libraries are made of them, so what is
 * written here can be added to but not changed. JSON has no maps and no bytes, which are written
 * as marked objects; an object that looks like a marked one is put inside one of its own.
 */
const TYPE = '$kalkaType'
const BYTES = '$bytes'
const MAP = 'kalka/map'
const OBJECT = 'kalka/object'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const mapFields = (value: object, change: (field: unknown) => unknown) =>
  Object.fromEntries(Object.entries(value).map(([name, field]) => [name, change(field)]))

function toJSONValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toJSONValue)
  if (typeof value !== 'object' || value === null) return value
  if (value instanceof Uint8Array) return { [BYTES]: fromUint8Array(value) }
  if (value instanceof Map) return { [TYPE]: MAP, entries: toJSONValue([...value]) }
  const fields = mapFields(value, toJSONValue)
  return TYPE in value || BYTES in value ? { [TYPE]: OBJECT, value: fields } : fields
}

function fromJSONValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(fromJSONValue)
  if (!isRecord(value)) return value
  const { [TYPE]: type, [BYTES]: bytes } = value
  if (type === OBJECT && isRecord(value.value)) return mapFields(value.value, fromJSONValue)
  if (type === MAP && Array.isArray(value.entries)) {
    const pairs = value.entries.filter((entry) => Array.isArray(entry) && entry.length === 2)
    return new Map(pairs.map(([key, entry]) => [fromJSONValue(key), fromJSONValue(entry)]))
  }
  return typeof bytes === 'string' ? toUint8Array(bytes) : mapFields(value, fromJSONValue)
}

const RevisionFile = v.pipe(
  v.string(),
  v.parseJson(),
  v.transform(fromJSONValue),
  SerializedLibraryRevisionSchema
)
const LatestFile = v.pipe(v.string(), v.parseJson(), StoredLibraryLatestManifestSchema)

const encodeText = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const decodeText = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

function refuseOversized(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength <= MAX_LIBRARY_REVISION_BYTES) return bytes
  throw new Error('Component library revision exceeds size limit')
}

export function encodeRevision(revision: ComponentLibraryRevision): Uint8Array {
  return refuseOversized(encodeText(toJSONValue(serializeLibraryRevision(revision))))
}

export function decodeRevision(bytes: Uint8Array): ComponentLibraryRevision {
  const { success, output, issues } = v.safeParse(RevisionFile, decodeText(refuseOversized(bytes)))
  if (success) return deserializeLibraryRevision(output)
  throw new Error(`Invalid component library revision: ${v.summarize(issues)}`)
}

/** The file that says which revision of a library is the latest. */
export function encodeLatest(summary: LibrarySummary): Uint8Array {
  return encodeText({ schemaVersion: 1, summary } satisfies StoredLibraryLatestManifest)
}

export function decodeLatest(bytes: Uint8Array): LibrarySummary {
  const { success, output } = v.safeParse(LatestFile, decodeText(bytes))
  if (success) return output.summary
  throw new Error('Invalid component library manifest')
}
