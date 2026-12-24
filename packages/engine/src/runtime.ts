import { toUint8Array } from 'js-base64'

import { ENGINE_WASM_BASE64 } from './wasm.generated'

export interface EngineExports {
  memory: WebAssembly.Memory
  engine_alloc(len: number): number
  engine_free(ptr: number, len: number): void
  engine_result_ptr(): number
  engine_result_len(): number
  engine_result_free(): void
  engine_inflate_raw(ptr: number, len: number): number
  engine_deflate_raw(ptr: number, len: number, level: number): number
  engine_sha1(ptr: number, len: number): number
  engine_kiwi_compact(ptr: number, len: number): number
  engine_fig_convert(ptr: number, len: number): number
  engine_page_parse(ptr: number, len: number): number
  engine_scratch(len: number): number
  engine_graph_key(len: number): number
  engine_graph_key_count(): number
  engine_graph_key_name(key: number): number
  engine_graph_new(): number
  engine_graph_drop(handle: number): void
  engine_graph_set_default(handle: number, key: number, len: number): number
  engine_graph_create(handle: number, len: number): number
  engine_graph_slot(handle: number, len: number): number
  engine_graph_id(handle: number, slot: number): number
  engine_graph_delete(handle: number, slot: number): number
  engine_graph_number(handle: number, slot: number, column: number): number
  engine_graph_set_number(handle: number, slot: number, column: number, value: number): number
  engine_graph_get(handle: number, slot: number, key: number): number
  engine_graph_set(handle: number, slot: number, key: number, len: number): number
  engine_graph_set_many(handle: number, slot: number, len: number): number
  engine_graph_clear(handle: number, slot: number, key: number): number
  engine_graph_own_fields(handle: number, slot: number): number
  engine_graph_read(handle: number, count: number, len: number): number
  engine_graph_slots_setting(handle: number, len: number): number
  engine_graph_slots_starting(handle: number, key: number, len: number): number
  engine_graph_slots_holding(handle: number, key: number, len: number): number
  engine_graph_slots_equal(handle: number, key: number, len: number): number
  engine_graph_parent(handle: number, slot: number): number
  engine_graph_children(handle: number, slot: number): number
  engine_graph_insert_child(handle: number, parent: number, slot: number, position: number): number
  engine_graph_detach(handle: number, slot: number): number
  engine_graph_len(handle: number): number
  engine_graph_slots(handle: number): number
  engine_graph_byte_size(handle: number): number
  engine_graph_load_fig(handle: number, ptr: number, len: number): number
  engine_graph_load_batch(handle: number, ptr: number, len: number): number
  engine_fig_open(ptr: number, len: number): number
  engine_fig_close(handle: number): void
  engine_fig_layers(handle: number, ptr: number, len: number): number
  engine_spatial_new(): number
  engine_spatial_drop(handle: number): void
  engine_spatial_load(handle: number, ptr: number, len: number): number
  engine_spatial_update(handle: number, ptr: number, len: number): number
  engine_spatial_query(
    handle: number,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number
  ): number
  engine_source_new(ptr: number, len: number): number
  engine_source_outline(handle: number): number
  engine_source_restore_ids(handle: number, ptr: number, len: number): number
  engine_source_drop(handle: number): void
  engine_source_text(handle: number): number
  engine_source_shown(
    handle: number,
    ptr: number,
    len: number,
    height: number,
    width: number,
    rem: number
  ): number
  engine_source_marked(handle: number, id: number, ptr: number, len: number): number
  engine_source_elements(handle: number, id: number, alone: number): number
  engine_source_rules(handle: number): number
  engine_source_rest(handle: number, ptr: number, len: number): number
  engine_source_states(handle: number, id: number, rest: number): number
  engine_source_edit(handle: number, ptr: number, len: number): number
}

type Operation =
  | 'engine_inflate_raw'
  | 'engine_deflate_raw'
  | 'engine_sha1'
  | 'engine_kiwi_compact'
  | 'engine_fig_convert'
  | 'engine_page_parse'
  | 'engine_graph_load_fig'
  | 'engine_graph_load_batch'

let instance: EngineExports | null | undefined
let enabled = true

function isEngineExports(value: WebAssembly.Exports): value is WebAssembly.Exports & EngineExports {
  return value.memory instanceof WebAssembly.Memory && typeof value.engine_alloc === 'function'
}

/**
 * The engine, compiled the first time it is asked for. Null where WebAssembly cannot run, such
 * as a page whose Content Security Policy refuses it: callers then use their JavaScript path.
 */
function load(): EngineExports | null {
  if (instance !== undefined) return instance
  try {
    const bytes = new Uint8Array(toUint8Array(ENGINE_WASM_BASE64))
    const module = new WebAssembly.Module(bytes)
    const exports = new WebAssembly.Instance(module, {}).exports
    instance = isEngineExports(exports) ? exports : null
  } catch {
    instance = null
  }
  return instance
}

/** Turns the engine off, or back on, for this context, as a comparison or a way out. */
export function setEngineEnabled(value: boolean): void {
  enabled = value
}

/** The engine's exports for code that calls them directly, such as the graph store; null when off. */
export function engineExports(): EngineExports | null {
  return enabled ? load() : null
}

/** Whether calls go to the Rust engine here, rather than returning undefined. */
export function engineAvailable(): boolean {
  return enabled && load() !== null
}

/**
 * Runs one operation on `input`: copies it into the engine's memory, runs it, and copies the
 * result out. Undefined when the engine is off or cannot load; throws the engine's message when
 * the operation fails.
 */
export function run(
  operation: Operation,
  input: Uint8Array | readonly Uint8Array[],
  /** The level for `engine_deflate_raw`, the store handle for the `engine_graph_load_` ones. */
  level?: number
): Uint8Array<ArrayBuffer> | undefined {
  const engine = enabled ? load() : null
  if (!engine) return undefined
  return takeResult(
    engine,
    withInput(engine, input instanceof Uint8Array ? [input] : input, (ptr, length) => {
      // The deflate level and the store's handle ride in the same extra argument.
      if (operation === 'engine_deflate_raw') return engine[operation](ptr, length, level ?? 6)
      if (operation === 'engine_graph_load_fig' || operation === 'engine_graph_load_batch')
        return engine[operation](level ?? 0, ptr, length)
      return engine[operation](ptr, length)
    })
  )
}

/**
 * Calls `use` with the parts in the engine's memory, one after another in a buffer of `length`
 * bytes at `ptr`, which is freed afterwards.
 */
export function withInput(
  engine: EngineExports,
  parts: readonly Uint8Array[],
  use: (ptr: number, length: number) => number
): number {
  const length = parts.reduce((total, part) => total + part.length, 0)
  const ptr = engine.engine_alloc(length)
  try {
    let offset = ptr
    for (const part of parts) {
      new Uint8Array(engine.memory.buffer, offset, part.length).set(part)
      offset += part.length
    }
    return use(ptr, length)
  } finally {
    engine.engine_free(ptr, length)
  }
}

/** Lends `bytes` to one call, in the engine's memory, and copies the call's result out. */
export function lend(
  engine: EngineExports,
  bytes: Uint8Array,
  call: (ptr: number, length: number) => number
): Uint8Array<ArrayBuffer> {
  const { length } = bytes
  const ptr = engine.engine_alloc(length)
  let status: number
  try {
    new Uint8Array(engine.memory.buffer, ptr, length).set(bytes)
    status = call(ptr, length)
  } finally {
    engine.engine_free(ptr, length)
  }
  return takeResult(engine, status)
}

/** Copies the last operation's result out of the engine; throws its message when it failed. */
export function takeResult(engine: EngineExports, status: number): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(
    engine.memory.buffer,
    engine.engine_result_ptr(),
    engine.engine_result_len()
  ).slice()
  engine.engine_result_free()
  if (status !== 0) throw new Error(new TextDecoder().decode(result))
  return result
}

/** A request part preceded by its length, a little-endian u32, as the engine reads parts. */
export function lengthPrefixed(part: Uint8Array): Uint8Array[] {
  const length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, part.length, true)
  return [length, part]
}
