import { describe, expect, test } from 'bun:test'

import { sha1 as nobleSha1 } from '@noble/hashes/legacy.js'
import { deflateSync, inflateSync } from 'fflate'

import {
  deflateRaw,
  engineAvailable,
  engineJSONReviver,
  inflateRaw,
  setEngineEnabled,
  sha1
} from '../src'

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

  test('says what is wrong with damaged data, not all it had inflated', () => {
    const deflated = deflateSync(randomBytes(100_000, 7))
    const cut = deflated.slice(0, deflated.length / 2)
    let message = ''
    try {
      inflateRaw(cut)
    } catch (error) {
      message = String(error)
    }
    expect(message).toContain('Invalid DEFLATE data')
    expect(message.length).toBeLessThan(200)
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

  test('revives bytes, and a blob named by index as the very bytes given for it', () => {
    const blob = new Uint8Array([1, 2])
    const text = '{"a":"\\u0000blob:1","b":["\\u0000blob:1"],"c":"\\u0000b64:/w==","d":"\\u00007"}'
    const parsed: unknown = JSON.parse(text, engineJSONReviver([new Uint8Array(), blob]))
    expect(parsed).toEqual({ a: blob, b: [blob], c: new Uint8Array([255]), d: 7n })
    const { a, b } = parsed as { a: Uint8Array; b: Uint8Array[] }
    expect(a).toBe(blob)
    expect(b[0]).toBe(blob)
    expect(() => JSON.parse('"\\u0000blob:2"', engineJSONReviver([blob]))).toThrow()
  })
})
