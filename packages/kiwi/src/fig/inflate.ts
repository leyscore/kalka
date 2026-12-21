import { inflateSync } from 'fflate'

import { inflateRaw } from '@kalka/engine'

/**
 * Inflates raw DEFLATE data with the Rust engine, about four times faster than fflate on a large
 * canvas, or with fflate where the engine cannot load. Throws on data that is not DEFLATE.
 */
export function inflateFigData(data: Uint8Array): Uint8Array {
  return inflateRaw(data) ?? inflateSync(data)
}
