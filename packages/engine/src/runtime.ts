import { toUint8Array } from 'js-base64'

import { ENGINE_WASM_BASE64 } from './wasm.generated'

interface EngineExports {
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
}

type Operation =
  | 'engine_inflate_raw'
  | 'engine_deflate_raw'
  | 'engine_sha1'
  | 'engine_kiwi_compact'
  | 'engine_fig_convert'
  | 'engine_page_parse'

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
  level?: number
): Uint8Array<ArrayBuffer> | undefined {
  const engine = enabled ? load() : null
  if (!engine) return undefined
  // Parts are copied one after another into one buffer, so a large input is copied only once.
  const parts = input instanceof Uint8Array ? [input] : input
  const length = parts.reduce((total, part) => total + part.length, 0)
  const ptr = engine.engine_alloc(length)
  let status: number
  try {
    let offset = ptr
    for (const part of parts) {
      new Uint8Array(engine.memory.buffer, offset, part.length).set(part)
      offset += part.length
    }
    status =
      operation === 'engine_deflate_raw'
        ? engine.engine_deflate_raw(ptr, length, level ?? 6)
        : engine[operation](ptr, length)
  } finally {
    engine.engine_free(ptr, length)
  }
  const result = new Uint8Array(
    engine.memory.buffer,
    engine.engine_result_ptr(),
    engine.engine_result_len()
  ).slice()
  engine.engine_result_free()
  if (status !== 0) throw new Error(new TextDecoder().decode(result))
  return result
}
