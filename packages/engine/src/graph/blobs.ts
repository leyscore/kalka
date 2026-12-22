/**
 * Byte arrays many values hold, such as a letter's outline, kept once and named by index. An
 * array is told apart by identity, and gets a number the second time a value holds it.
 */
export class BlobTable {
  list: Uint8Array[] = []
  private readonly indexes = new WeakMap<Uint8Array, number>()
  private readonly seenOnce = new WeakSet<Uint8Array>()

  /**
   * The number of `bytes`, or undefined the first time it is asked. The table keeps a copy, as
   * the array may be a view that would keep a whole file in memory.
   */
  indexOf(bytes: Uint8Array): number | undefined {
    const known = this.indexes.get(bytes)
    if (known !== undefined) return known
    if (!this.seenOnce.has(bytes)) {
      this.seenOnce.add(bytes)
      return undefined
    }
    const index = this.list.length
    this.append([bytes.slice()])
    this.indexes.set(bytes, index)
    return index
  }

  /** Adds blobs as they are, numbered on from the last one. */
  append(blobs: readonly Uint8Array[]): void {
    for (const blob of blobs) this.indexes.set(blob, this.list.push(blob) - 1)
  }

  /** Makes `blobs` the whole table. */
  replace(blobs: readonly Uint8Array[]): void {
    this.list = []
    this.append(blobs)
  }
}
