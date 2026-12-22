import { isPlainObject } from 'es-toolkit/predicate'
import * as v from 'valibot'

/**
 * A Blob as conversations keep it: its type and its bytes. Safari's private windows cannot keep
 * a Blob itself, and give up the whole write over one ("Error preparing Blob/File data to be
 * stored in object store"): a single picture would then stop every later save.
 */
const StoredBlob = v.object({
  bytes: v.instance(ArrayBuffer),
  type: v.string(),
  storedBlob: v.literal(true)
})

/** `value` with `change` applied to each entry of its arrays and plain objects, one level down. */
function mapEntries(value: unknown, change: (entry: unknown) => unknown): unknown {
  if (Array.isArray(value)) return value.map(change)
  if (!isPlainObject(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, change(entry)]))
}

/**
 * Copies `value` with each Blob replaced by its bytes and media type. Bytes can be stored in every
 * browser, Blobs cannot.
 */
export async function toStorableBlobs(value: unknown): Promise<unknown> {
  // The Blobs are found first and read together, so nothing waits on the text around them.
  const reads: Promise<void>[] = []
  const store = (entry: unknown): unknown => {
    if (!(entry instanceof Blob)) return mapEntries(entry, store)
    const stored = { storedBlob: true, type: entry.type, bytes: new ArrayBuffer(0) }
    const read = async () => {
      stored.bytes = await entry.arrayBuffer()
    }
    reads.push(read())
    return stored
  }
  const storable = store(value)
  await Promise.all(reads)
  return storable
}

/**
 * Turns stored bytes into Blobs again. Conversations from before this format hold real Blobs, which
 * pass through.
 */
export function fromStorableBlobs(value: unknown): unknown {
  return v.is(StoredBlob, value)
    ? new Blob([value.bytes], { type: value.type })
    : mapEntries(value, fromStorableBlobs)
}
