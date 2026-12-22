import type { LibraryObjectStore } from '@/app/integrations/storage'

interface StoredFile {
  bytes: Uint8Array
  etag: string
}

/** A shared storage in memory, which can go offline and swaps a file only if it did not change. */
export class LibraryFiles implements LibraryObjectStore {
  readonly #files = new Map<string, StoredFile>()
  #writes = 0
  offline = false

  /** The paths of the files, in the order they were first written. */
  get paths(): string[] {
    return [...this.#files.keys()]
  }

  readText(path: string): string {
    return new TextDecoder().decode(this.#reach().get(path)?.bytes)
  }

  writeText(path: string, text: string): void {
    this.#write(path, new TextEncoder().encode(text))
  }

  async getObject(path: string): Promise<Uint8Array | null> {
    return this.#reach().get(path)?.bytes ?? null
  }

  getObjectValue? = async (path: string) => {
    const { bytes = null, etag = null } = this.#reach().get(path) ?? {}
    return { bytes, etag }
  }

  async putObject(
    path: string,
    bytes: Uint8Array,
    _contentType: string,
    { ifMatch, ifNoneMatch }: { ifMatch?: string; ifNoneMatch?: '*' } = {}
  ): Promise<void> {
    const present = this.#reach().get(path)
    if ((ifNoneMatch && present) || (ifMatch && ifMatch !== present?.etag))
      throw new Error('The file has changed')
    this.#write(path, bytes)
  }

  async listObjects(prefix: string) {
    return [...this.#reach()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, { bytes }]) => ({ key, size: bytes.byteLength, etag: null }))
  }

  #reach(): Map<string, StoredFile> {
    if (this.offline) throw new Error('offline')
    return this.#files
  }

  #write(path: string, bytes: Uint8Array): void {
    this.#files.set(path, { bytes: Uint8Array.from(bytes), etag: `etag-${++this.#writes}` })
  }
}
