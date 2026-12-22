import type { StorageDocument, StorageProviderID } from '@/app/integrations/storage'

import { rowOfKept, rowOfListed, type DocumentRow, type DocumentToKeep } from './row'
import { createDatabaseShelf, createMemoryShelf, type DocumentShelf } from './shelf'

/** What a row becomes; null leaves it as it is. */
type RowChange = (row: DocumentRow) => Partial<DocumentRow> | null

/** The stored documents this device keeps, so that they open at once, and without a network. */
export class LocalDocuments {
  readonly #shelf: DocumentShelf

  constructor(shelf: DocumentShelf) {
    this.#shelf = shelf
  }

  /** The newest first, those deleted here included. */
  async list(): Promise<DocumentRow[]> {
    const rows = await this.#shelf.rows()
    return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  find(id: string): Promise<DocumentRow | undefined> {
    return this.#shelf.row(id)
  }

  file(id: string): Promise<Uint8Array | null> {
    return this.#shelf.file('fig', id)
  }

  picture(id: string): Promise<Uint8Array | null> {
    return this.#shelf.file('thumb', id)
  }

  keep(document: DocumentToKeep): Promise<DocumentRow> {
    const { id, file, picture } = document
    return this.#shelf.write(['fig', 'thumb'], async (writer) => {
      const row = rowOfKept(document, await writer.row(id))
      await writer.putFile('fig', id, file)
      if (picture?.byteLength) await writer.putFile('thumb', id, picture)
      else if (picture) await writer.remove('thumb', id)
      await writer.putRow(row)
      return row
    })
  }

  /** Notes documents seen in the workspace. One already known has more to say than its listing. */
  async note(providerId: StorageProviderID, documents: readonly StorageDocument[]): Promise<void> {
    if (documents.length === 0) return
    await this.#shelf.write([], async (writer) => {
      for (const document of documents) {
        if (await writer.row(document.id)) continue
        await writer.putRow(rowOfListed(providerId, document))
      }
    })
  }

  /** Keeps a document's picture. The document itself is as much, or as little, saved as before. */
  keepPicture(id: string, picture: Uint8Array): Promise<void> {
    return this.#shelf.write(['thumb'], async (writer) => {
      const row = await writer.row(id)
      if (!row) return
      await writer.putFile('thumb', id, picture)
      await writer.putRow({ ...row, hasThumb: true })
    })
  }

  /** Changes a row given what it is at that moment; answers whether it did. */
  revise(id: string, change: RowChange): Promise<boolean> {
    return this.#shelf.write([], async (writer) => {
      const row = await writer.row(id)
      const changes = row && change(row)
      if (!changes) return false
      await writer.putRow({ ...row, ...changes, id })
      return true
    })
  }

  /** Drops a document's file, to be downloaded again when it is next opened. */
  forgetFile(id: string): Promise<void> {
    return this.#shelf.write(['fig'], async (writer) => {
      const row = await writer.row(id)
      if (!row) return
      await writer.remove('fig', id)
      await writer.putRow({ ...row, hasFig: false, figSize: 0 })
    })
  }

  async remove(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return
    await this.#shelf.write(['fig', 'thumb'], async (writer) => {
      for (const id of ids) {
        for (const store of ['meta', 'fig', 'thumb'] as const) await writer.remove(store, id)
      }
    })
  }
}

let documents: LocalDocuments | undefined

/** The app's one set of stored documents. */
export function localDocuments(): LocalDocuments {
  documents ??= new LocalDocuments(
    typeof indexedDB === 'undefined' ? createMemoryShelf() : createDatabaseShelf()
  )
  return documents
}
