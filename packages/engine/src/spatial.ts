import { engineExports, takeResult, type EngineExports } from './runtime'

/** Numbers in one record of a batch: `slot, minX, minY, maxX, maxY`. */
export const SPATIAL_RECORD = 5

/** Frees an index's memory in the engine once the object that names it is collected. */
const released = new FinalizationRegistry<{ engine: EngineExports; handle: number }>(
  ({ engine, handle }) => engine.engine_spatial_drop(handle)
)

/**
 * An R-tree of boxes in the engine's memory, each named by a slot number the caller hands out.
 * Boxes go in by batches of {@link SPATIAL_RECORD} numbers per slot, `slot, minX, minY, maxX,
 * maxY`; a NaN `minX` removes the slot. A box that is not finite and in order is left out.
 */
export class SpatialIndex {
  private constructor(
    private readonly engine: EngineExports,
    private readonly handle: number
  ) {
    released.register(this, { engine, handle }, this)
  }

  /** A new empty index, or undefined where the engine is off or cannot load. */
  static create(): SpatialIndex | undefined {
    const engine = engineExports()
    return engine ? new SpatialIndex(engine, engine.engine_spatial_new()) : undefined
  }

  /** Replaces every box with those of `batch`. */
  load(batch: Float64Array): void {
    this.send('engine_spatial_load', batch)
  }

  /** Sets or removes the slots of `batch`; the others stay. */
  update(batch: Float64Array): void {
    if (batch.length > 0) this.send('engine_spatial_update', batch)
  }

  /** The slots whose boxes touch the rectangle, edges included, in no particular order. */
  query(minX: number, minY: number, maxX: number, maxY: number): Uint32Array<ArrayBuffer> {
    const status = this.engine.engine_spatial_query(this.handle, minX, minY, maxX, maxY)
    const bytes = takeResult(this.engine, status)
    return new Uint32Array(bytes.buffer, 0, bytes.length / 4)
  }

  /** Frees the index now rather than when it is collected; it must not be used afterwards. */
  dispose(): void {
    released.unregister(this)
    this.engine.engine_spatial_drop(this.handle)
  }

  private send(
    operation: 'engine_spatial_load' | 'engine_spatial_update',
    batch: Float64Array
  ): void {
    const { engine } = this
    const length = batch.byteLength
    const ptr = engine.engine_alloc(length)
    let status: number
    try {
      new Uint8Array(engine.memory.buffer, ptr, length).set(
        new Uint8Array(batch.buffer, batch.byteOffset, length)
      )
      status = engine[operation](this.handle, ptr, length)
    } finally {
      engine.engine_free(ptr, length)
    }
    takeResult(engine, status)
  }
}
