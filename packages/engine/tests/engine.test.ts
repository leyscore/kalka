import { describe, expect, test } from 'bun:test'

import { sha1 as nobleSha1 } from '@noble/hashes/legacy.js'
import { deflateSync, inflateSync } from 'fflate'

import { deflateRaw, engineAvailable, inflateRaw, setEngineEnabled, sha1 } from '../src'

function randomBytes(length: number, seed: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length)
  let state = seed
  for (let index = 0; index < length; index++) {
    state = (state * 1103515245 + 12345) >>> 0
    // Runs of repeated bytes so DEFLATE has something to find.
    bytes[index] = index % 7 < 3 ? 0x41 : state >>> 24
  }
  return bytes
}

const samples = [0, 1, 55, 56, 64, 1000, 70_000, 1_000_003].map((length, index) =>
  randomBytes(length, index + 1)
)

describe('@kalka/engine', () => {
  test('loads its WebAssembly here', () => {
    expect(engineAvailable()).toBe(true)
  })

  test('SHA-1 gives the same digest as @noble/hashes', () => {
    for (const sample of samples) expect(sha1(sample)).toEqual(nobleSha1(sample))
  })

  test('inflates what fflate deflates, byte for byte', () => {
    for (const sample of samples) expect(inflateRaw(deflateSync(sample))).toEqual(sample)
  })

  test('fflate inflates what the engine deflates', () => {
    for (const sample of samples) {
      const deflated = deflateRaw(sample)
      if (!deflated) throw new Error('Expected the engine to deflate')
      expect(new Uint8Array(inflateSync(deflated))).toEqual(sample)
    }
  })

  test('throws on data that is not DEFLATE', () => {
    expect(() => inflateRaw(new Uint8Array([0xff, 0xff, 0xff, 0xff]))).toThrow()
  })

  test('returns undefined when turned off, so callers use JavaScript', () => {
    setEngineEnabled(false)
    try {
      expect(engineAvailable()).toBe(false)
      expect(sha1(samples[2])).toBeUndefined()
      expect(inflateRaw(deflateSync(samples[2]))).toBeUndefined()
    } finally {
      setEngineEnabled(true)
    }
  })
})
