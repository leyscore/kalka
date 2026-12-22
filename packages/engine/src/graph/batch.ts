import { BlobTable } from './blobs'
import { type GraphValue, ValueWriter } from './value'

/**
 * Layers written for a store on another thread: plain data, whose `layers` can be transferred.
 * Writing one needs no engine. `GraphStore.loadBatch` adds them to a store in one call.
 */
export interface LayerBatch {
  /** The names behind the key numbers `layers` uses. */
  keys: string[]
  /** The byte arrays several values share, which `layers` names by index. */
  blobs: Uint8Array[]
  layers: Uint8Array<ArrayBuffer>
}

export class LayerBatchWriter {
  private readonly keys = new Map<string, number>()
  private readonly blobs = new BlobTable()
  private readonly writer = new ValueWriter(
    {
      id: (name) => this.key(name),
      name: () => {
        throw new Error('A batch writer reads nothing back')
      }
    },
    (bytes) => this.blobs.indexOf(bytes)
  )

  constructor() {
    // Values the layers share: none, as finding them is left to the store.
    this.writer.writeCount(0)
  }

  private key(name: string): number {
    const known = this.keys.get(name)
    if (known !== undefined) return known
    const id = this.keys.size
    this.keys.set(name, id)
    return id
  }

  /** Writes a layer; false, leaving the batch without it, when a field holds what a store cannot. */
  add(id: string, fields: Readonly<Record<string, GraphValue>>): boolean {
    const { writer } = this
    const start = writer.length
    try {
      writer.write(id)
      const names = Object.keys(fields)
      writer.writeCount(names.length)
      for (const name of names) {
        writer.writeKey(this.key(name))
        writer.write(fields[name])
      }
      return true
    } catch {
      writer.length = start
      return false
    }
  }

  finish(): LayerBatch {
    return {
      keys: [...this.keys.keys()],
      blobs: this.blobs.list,
      layers: this.writer.view().slice()
    }
  }
}
