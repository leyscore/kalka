import { describe, expect, test } from 'bun:test'

import {
  BLEND_MODES,
  buildMultiplayerURL,
  FIG_WIRE_MAGIC,
  figmaSchema,
  getKiwiMessageType,
  hasFigWireHeader,
  isKiwiMessage,
  isZstdCompressed,
  MESSAGE_TYPES,
  NODE_PHASES,
  NODE_TYPES,
  PAINT_TYPES,
  parseVarint,
  skipFigWireHeader,
  ZSTD_MAGIC
} from '../src/fig'
import {
  guidToString,
  isUnsetGuid,
  parseVariableId,
  stringToGuid,
  UNSET_GUID
} from '../src/fig/guid'
import { expectEnumValue } from '../src/schema-runtime'

test('every numbered name has the number Figma’s schema gives it', () => {
  const enums = {
    MessageType: MESSAGE_TYPES,
    NodePhase: NODE_PHASES,
    NodeType: NODE_TYPES,
    BlendMode: BLEND_MODES,
    PaintType: PAINT_TYPES
  }
  for (const [type, members] of Object.entries(enums))
    for (const [name, value] of Object.entries(members))
      expectEnumValue(figmaSchema, type, name, value)
})

describe('the first bytes of data', () => {
  test('tell a message and its type', () => {
    expect(getKiwiMessageType(Uint8Array.of(1, MESSAGE_TYPES.SIGNAL, 0))).toBe(4)
    expect(isKiwiMessage(Uint8Array.of(1))).toBe(false)
    expect(getKiwiMessageType(Uint8Array.of(2, 4))).toBeNull()
  })

  test('tell Zstandard data, and a header put before it', () => {
    const framed = Uint8Array.of(
      ...new TextEncoder().encode(FIG_WIRE_MAGIC),
      9,
      0,
      0,
      0,
      ...ZSTD_MAGIC
    )

    expect(hasFigWireHeader(framed)).toBe(true)
    expect(isZstdCompressed(framed)).toBe(false)
    expect(isZstdCompressed(skipFigWireHeader(framed))).toBe(true)
    expect(skipFigWireHeader(ZSTD_MAGIC)).toBe(ZSTD_MAGIC)
    expect(isZstdCompressed(ZSTD_MAGIC.subarray(1))).toBe(false)
  })
})

test.each([
  [[0], 0, 1],
  [[0x7f, 5], 127, 1],
  [[0x80, 1], 128, 2],
  [[0xe5, 0x8e, 0x26], 624_485, 3]
])('reads the integer in %p', (bytes, value, end) => {
  expect(parseVarint(Uint8Array.from(bytes), 0)).toEqual([value, end])
})

test('an editor connects to its own file', () => {
  const url = new URL(buildMultiplayerURL('key', 'mine'))

  expect(url.origin + url.pathname).toBe('wss://www.figma.com/api/multiplayer/key')
  expect(Object.fromEntries(url.searchParams)).toEqual({
    role: 'editor',
    version: '151',
    recentReload: '0',
    tracking_session_id: 'mine'
  })
})

describe('a GUID', () => {
  const guid = { sessionID: 80, localID: 443 }

  test('is written as its two numbers, and read with a variable’s prefix or none', () => {
    expect(guidToString(guid)).toBe('80:443')
    for (const text of ['80:443', 'VariableID:80:443', 'VariableCollectionId:80:443'])
      expect(stringToGuid(text)).toEqual(guid)
  })

  test('of a variable needs the prefix', () => {
    expect(parseVariableId('VariableID:80:443')).toEqual(guid)
    for (const text of ['80:443', 'VariableID:80', 'VariableID:key/80:443'])
      expect(parseVariableId(text)).toBeNull()
  })

  test('names nothing when every bit is set', () => {
    expect(isUnsetGuid(UNSET_GUID)).toBe(true)
    expect(isUnsetGuid(guid)).toBe(false)
  })
})
