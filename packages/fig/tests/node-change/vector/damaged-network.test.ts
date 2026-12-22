import { expect, test } from 'bun:test'

import { decodeVectorNetworkBlob, encodeVectorNetworkBlob } from '#fig/node-change/vector/network'

import type { VectorNetwork } from '@kalka/scene-graph'

const still = { x: 0, y: 0 }
const triangle: VectorNetwork = {
  vertices: [still, { x: 10, y: 0 }, { x: 5, y: 8 }],
  segments: [0, 1, 2].map((start) => ({
    start,
    end: (start + 1) % 3,
    tangentStart: still,
    tangentEnd: still
  })),
  regions: [{ windingRule: 'EVENODD', loops: [[0, 1, 2]] }]
}

test('a network blob is read wherever it starts in the file', () => {
  const blob = encodeVectorNetworkBlob(triangle)
  const file = new Uint8Array(blob.length + 3)
  file.set(blob, 3)
  expect(decodeVectorNetworkBlob(file.subarray(3))).toEqual(decodeVectorNetworkBlob(blob))
})

test('a network blob that ends early or counts wrong is refused at once', () => {
  const blob = encodeVectorNetworkBlob(triangle)
  expect(() => decodeVectorNetworkBlob(blob.subarray(0, -4))).toThrow(RangeError)
  const endless = blob.slice()
  endless.fill(0xff, 0, 4)
  expect(() => decodeVectorNetworkBlob(endless)).toThrow(RangeError)
})
