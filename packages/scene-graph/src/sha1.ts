import { sha1 as nobleSha1 } from '@noble/hashes/legacy.js'

import { sha1 as engineSha1 } from '@kalka/engine'

/**
 * The SHA-1 digest of `data`, from the Rust engine, two to four times faster than JavaScript, or
 * from @noble/hashes where the engine cannot load. Both give the same bytes.
 */
export function sha1(data: Uint8Array): Uint8Array {
  return engineSha1(data) ?? nobleSha1(data)
}
