import type { LayerBatch } from './graph/batch'
import { ValueReader } from './graph/value'
import { type EngineExports, engineExports, lengthPrefixed, takeResult, withInput } from './runtime'

/** A decompressed `.fig` message, and what its layers are compared to. */
export interface FigReaderInput {
  /** The binary schema the message is written in. */
  schema: Uint8Array
  message: Uint8Array
  /** The message's blobs. */
  blobs: readonly Uint8Array[]
  /**
   * What a new layer of each type holds, a layer per type with the type as its id: converted
   * layers leave out what they have the same. It names no blob.
   */
  usual: LayerBatch
}

/** Where a layer to convert is: in the message, and in the page. */
export interface FigLayerPlace {
  /** Where the layer's record starts in the message. */
  start: number
  /** The index of its parent among the layers converted with it; -1 for the parent they share. */
  parent: number
}

/** Converted layers, and those the engine leaves to the JavaScript conversion. */
export interface FigLayers {
  batch: LayerBatch
  /** Indexes of layers without a parent among those asked for, left out with all they hold. */
  failed: number[]
}

/** The engine's "no index" and "no handle", as an unsigned number. */
const NONE = 0xffff_ffff

/** Closes the engine's side of a reader nothing refers to any more. */
const forgotten = new FinalizationRegistry<{ engine: EngineExports; handle: number }>(
  ({ engine, handle }) => engine.engine_fig_close(handle)
)

/** The bytes of little-endian u32s, on any machine. */
function u32s(numbers: readonly number[]): Uint8Array {
  const view = new DataView(new ArrayBuffer(numbers.length * 4))
  for (const [index, number] of numbers.entries()) view.setUint32(index * 4, number, true)
  return new Uint8Array(view.buffer)
}

/**
 * A `.fig` message open in the engine's memory, whose layers it converts straight into batches
 * for a graph store, with no object made for any of them. It converts only layers that need
 * nothing beyond their own record.
 */
export class FigReader {
  private constructor(
    private readonly engine: EngineExports,
    private readonly handle: number,
    private readonly blobs: readonly Uint8Array[]
  ) {
    forgotten.register(this, { engine, handle }, this)
  }

  /** Opens a message; undefined where the engine is off or cannot load. */
  static open({ schema, message, blobs, usual }: FigReaderInput): FigReader | undefined {
    const engine = engineExports()
    if (!engine) return undefined
    const blobBytes = blobs.reduce((total, blob) => total + blob.length, 0)
    const parts = [
      ...lengthPrefixed(new TextEncoder().encode(usual.keys.join('\0'))),
      ...lengthPrefixed(usual.layers),
      ...lengthPrefixed(schema),
      ...lengthPrefixed(u32s(blobs.map((blob) => blob.length))),
      u32s([blobBytes]),
      ...blobs,
      message
    ]
    const handle = withInput(engine, parts, (ptr, length) => engine.engine_fig_open(ptr, length))
    if (handle >>> 0 === NONE) takeResult(engine, 1)
    return new FigReader(engine, handle, blobs)
  }

  /**
   * The layers at `places` as a batch of whole layers: siblings in order, and each layer followed
   * by all it holds. Those without a parent among them go in the layer `parentId`.
   */
  layers(parentId: string, places: readonly FigLayerPlace[]): FigLayers {
    const { engine, handle } = this
    const list = places.flatMap(({ start, parent }) => [start, parent < 0 ? NONE : parent])
    const parts = [...lengthPrefixed(new TextEncoder().encode(parentId)), u32s(list)]
    const status = withInput(engine, parts, (ptr, length) =>
      engine.engine_fig_layers(handle, ptr, length)
    )
    const answer = takeResult(engine, status)
    const reader = new ValueReader(answer, {
      id: () => 0,
      name: () => {
        throw new Error('A layer batch starts with lists')
      }
    })
    const keys = reader.read() as string[]
    const blobs = (reader.read() as number[]).map((index) => this.blobs[index])
    const failed = reader.read() as number[]
    return { batch: { keys, blobs, layers: answer.slice(reader.at) }, failed }
  }

  /** Closes the message now rather than when the reader is collected; it cannot be used after. */
  dispose(): void {
    forgotten.unregister(this)
    this.engine.engine_fig_close(this.handle)
  }
}
