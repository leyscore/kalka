import { isPlainObject } from 'es-toolkit/predicate'
import * as v from 'valibot'

/**
 * WebKit's IndexedDB cannot store Blobs in private contexts, such as Safari Private Browsing,
 * and aborts the whole write ("Error preparing Blob/File data to be stored in object store"),
 * so attachment previews and tool change images would stop every later save. Conversations
 * are stored with each Blob as its type and bytes instead, which every engine can store.
 */
const StoredBlob = v.object({
  storedBlob: v.literal(true),
  type: v.string(),
  bytes: v.instance(ArrayBuffer)
})

/** `value` with `change` applied to each entry of its arrays and plain objects, one level down. */
function mapEntries(value: unknown, change: (entry: unknown) => unknown): unknown {
  if (Array.isArray(value)) return value.map(change)
  if (!isPlainObject(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, change(entry)]))
}

/** `value` with every Blob in it, at any depth of arrays and plain objects, as its bytes. */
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

/** The inverse of `toStorableBlobs`; Blobs stored before it existed are kept as they are. */
export function fromStorableBlobs(value: unknown): unknown {
  return v.is(StoredBlob, value)
    ? new Blob([value.bytes], { type: value.type })
    : mapEntries(value, fromStorableBlobs)
}
