import { beforeAll, expect, test } from 'bun:test'

import {
  createNodeChange,
  nodeChangesMessage,
  decodeMessage,
  encodeMessage,
  initCodec,
  isCodecReady,
  peekMessageType,
  type NodeChange
} from '../src/fig/codec'
import { MESSAGE_TYPES } from '../src/fig/protocol'

const TEAL = { r: 0, g: 0.5, b: 0.5, a: 1 }
const BOX = {
  sessionID: 4,
  localID: 9,
  parentSessionID: 0,
  parentLocalID: 1,
  type: 'RECTANGLE',
  name: 'Box',
  x: 16,
  y: 32,
  width: 64,
  height: 128
}

beforeAll(initCodec)

test('a new layer’s record has its box, its place and its paints', () => {
  expect(isCodecReady()).toBe(true)
  expect(createNodeChange({ ...BOX, fill: TEAL, stroke: TEAL, cornerRadius: 0 })).toMatchObject({
    guid: { sessionID: 4, localID: 9 },
    parentIndex: { guid: { sessionID: 0, localID: 1 }, position: '!' },
    size: { x: 64, y: 128 },
    transform: { m00: 1, m02: 16, m11: 1, m12: 32 },
    fillPaints: [{ type: 'SOLID', color: TEAL }],
    strokePaints: [{ type: 'SOLID', color: TEAL }],
    strokeWeight: 1,
    cornerRadius: 0
  })
  const plain = createNodeChange(BOX)
  expect(plain).not.toHaveProperty('fillPaints')
  expect(plain).not.toHaveProperty('strokeWeight')
})

test('a message with a layer bound to a variable comes back as it went', () => {
  const alias = { guid: { sessionID: 7, localID: 3 } }
  const layer: NodeChange = {
    ...createNodeChange(BOX),
    fillPaints: [
      {
        type: 'SOLID',
        color: TEAL,
        colorVar: { value: { alias }, dataType: 'ALIAS', resolvedDataType: 'COLOR' }
      }
    ]
  }
  const message = nodeChangesMessage([layer], { sessionID: 4, reconnectSequenceNumber: 2 })

  const bytes = encodeMessage(message)

  expect(peekMessageType(bytes)).toBe(MESSAGE_TYPES.NODE_CHANGES)
  expect(decodeMessage(bytes)).toEqual(message)
})
