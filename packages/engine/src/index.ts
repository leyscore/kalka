import { run } from './runtime'

export { engineAvailable, setEngineEnabled } from './runtime'

/**
 * Inflates raw DEFLATE data (no zlib or gzip header), as `fflate.inflateSync` does. Undefined
 * when the engine is off or cannot load here; throws when the data is not valid DEFLATE.
 */
export function inflateRaw(data: Uint8Array): Uint8Array<ArrayBuffer> | undefined {
  return run('engine_inflate_raw', data)
}

/** Deflates to raw DEFLATE data at `level` (0 to 10), or undefined without the engine. */
export function deflateRaw(data: Uint8Array, level = 6): Uint8Array<ArrayBuffer> | undefined {
  return run('engine_deflate_raw', data, level)
}

/** The 20-byte SHA-1 digest of `data`, or undefined without the engine. */
export function sha1(data: Uint8Array): Uint8Array<ArrayBuffer> | undefined {
  return run('engine_sha1', data)
}
