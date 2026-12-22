import { once } from 'es-toolkit'
import { deleteDB, openDB } from 'idb'

import { APP_DATABASE_NAMES } from './database-names'

/**
 * Bytes in a row. No one form does for every browser: Chromium refuses more than 127 MiB unless
 * it is a Blob, which it keeps as a file, and WebKit refuses any Blob in private browsing. Rows
 * may hold any of the three, the last one written only by early versions.
 */
export type StoredBinary = Blob | Uint8Array | ArrayBuffer

export type StoreBinary = (bytes: Uint8Array) => StoredBinary

/** The same bytes, copied only when their memory is shared with a worker, which no row can hold. */
function unshared(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const { buffer, byteOffset, byteLength } = bytes
  return buffer instanceof ArrayBuffer
    ? new Uint8Array(buffer, byteOffset, byteLength)
    : new Uint8Array(bytes)
}

/**
 * Whether this browser keeps Blobs, learned by keeping one in a database made for it. Trying it on
 * the app's own rows is no option: in WebKit a transaction refused a Blob can stay open for good,
 * and every later write waits behind it.
 */
const keepsBlobs = once(async (): Promise<boolean> => {
  const name = APP_DATABASE_NAMES.blobProbe
  const probe = await openDB(name, 1, {
    upgrade: (made) => void made.createObjectStore('probe')
  }).catch(() => null)
  // That no database opens says nothing about Blobs.
  if (!probe) return true
  const kept = await probe.put('probe', new Blob(['?']), 0).then(
    () => true,
    () => false
  )
  probe.close()
  await deleteDB(name).catch(() => undefined)
  return kept
})

/**
 * How to put bytes in a row here. To be awaited before the transaction is opened, which would
 * otherwise end while waiting.
 */
export async function binaryStorage(): Promise<StoreBinary> {
  if (await keepsBlobs()) return (bytes) => new Blob([unshared(bytes)])
  return unshared
}

export async function readStoredBinary(row: StoredBinary | undefined): Promise<Uint8Array | null> {
  if (row === undefined || row instanceof Uint8Array) return row ?? null
  return new Uint8Array(row instanceof Blob ? await row.arrayBuffer() : row)
}
