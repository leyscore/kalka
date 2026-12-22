const decoder = new TextDecoder()
const encoder = new TextEncoder()

/** One 32-bit word seen both ways, to take a float's bits and to put them back. */
const floatWord = new Float32Array(1)
const bitsWord = new Uint32Array(floatWord.buffer)

const INITIAL_CAPACITY = 256
/** Strings up to this many bytes are built here; the decoder's fixed cost pays off above it. */
const SHORT_STRING = 24
/** UTF-8 never takes more bytes than this for one UTF-16 unit. */
const MAX_BYTES_PER_UNIT = 3

const MAX_UINT = 2 ** 32 - 1
const MAX_INT = 2 ** 31 - 1
const MIN_INT = -(2 ** 31)

/**
 * The same memory as a plain `Uint8Array`. A Node `Buffer` is one too, but its `slice` gives a
 * view that keeps the whole file alive where every other array gives a copy.
 */
export function plainBytes(data: Uint8Array): Uint8Array {
  return data.constructor === Uint8Array
    ? data
    : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

/** Kiwi's 64-bit varint: eight bytes of seven bits, then one whole byte. */
const LONG_GROUPS = 8
const LONG_BITS = 64

function toBigInt(value: bigint | string): bigint {
  if (typeof value === 'bigint') return value
  if (typeof value === 'string') return BigInt(value)
  throw new Error(`Expected bigint but got ${typeof value}: ${String(value)}`)
}

/**
 * Bytes read from `offset` on and written at the end, in Kiwi's encodings. Reading does not
 * check for the end of the data, except in strings: past it, numbers read as zero, which ends
 * whatever message is being read.
 */
export class ByteBuffer {
  /** Where the next value is read from. */
  offset = 0
  /** How many bytes the buffer holds; writing appends after them. */
  length: number
  private data: Uint8Array

  constructor(data: Uint8Array = new Uint8Array(0)) {
    if (!(data instanceof Uint8Array)) throw new Error('A ByteBuffer reads a Uint8Array')
    this.data = plainBytes(data)
    this.length = data.length
  }

  /** The bytes this buffer reads, as a view rather than a copy. */
  get bytes() {
    return this.data
  }

  /**
   * What the buffer holds, as a view of its memory: copy it before transferring it to another
   * thread, which would detach every other view of the same memory.
   */
  toUint8Array() {
    return this.data.subarray(0, this.length)
  }

  readByte() {
    return this.data[this.offset++]
  }

  readByteArray() {
    const size = this.readVarUint()
    const from = this.offset
    this.offset += size
    return this.data.slice(from, this.offset)
  }

  skipByteArray() {
    const size = this.readVarUint()
    this.offset += size
  }

  readVarUint() {
    const { data } = this
    let byte = data[this.offset++]
    // Most field IDs, enum values and lengths fit in one byte.
    if (byte < 0x80) return byte
    let value = byte & 0x7f
    for (let shift = 7; shift < 35; shift += 7) {
      byte = data[this.offset++]
      value |= (byte & 0x7f) << shift
      if (byte < 0x80) break
    }
    return value >>> 0
  }

  readVarInt() {
    const zigzag = this.readVarUint()
    return (zigzag >>> 1) ^ -(zigzag & 1)
  }

  /** A float with its exponent moved to the first byte, so that zero takes that byte alone. */
  readVarFloat() {
    const { data, offset } = this
    if (data[offset] === 0) {
      this.offset = offset + 1
      return 0
    }
    const rotated =
      data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16) | (data[offset + 3] << 24)
    this.offset = offset + 4
    bitsWord[0] = (rotated << 23) | (rotated >>> 9)
    return floatWord[0]
  }

  skipVarFloat() {
    this.offset += this.data[this.offset] === 0 ? 1 : 4
  }

  /** A byte of a 64-bit number, which does not read as zero past the end. */
  private readLongByte() {
    if (this.offset >= this.length) throw new Error('Unterminated 64-bit number in Kiwi message')
    return this.readByte()
  }

  readVarUint64() {
    // Two halves of 28 bits each, as shifts on numbers stop at 32.
    let low = 0
    let high = 0
    for (let group = 0; group < LONG_GROUPS; group++) {
      const byte = this.readLongByte()
      if (group < 4) low |= (byte & 0x7f) << (group * 7)
      else high |= (byte & 0x7f) << ((group - 4) * 7)
      if (!(byte & 0x80)) return (BigInt(high) << 28n) | BigInt(low)
    }
    const top = BigInt(this.readLongByte())
    return (top << 56n) | (BigInt(high) << 28n) | BigInt(low)
  }

  readVarInt64() {
    const zigzag = this.readVarUint64()
    return zigzag & 1n ? ~(zigzag >> 1n) : zigzag >> 1n
  }

  skipVarInt64() {
    for (let group = 0; group < LONG_GROUPS; group++) if (!(this.readLongByte() & 0x80)) return
    this.readLongByte()
  }

  readString() {
    const from = this.offset
    this.skipString()
    const end = this.offset - 1
    if (end - from > SHORT_STRING) return decoder.decode(this.data.subarray(from, end))
    let text = ''
    for (let index = from; index < end; index++) {
      const byte = this.data[index]
      if (byte >= 0x80) return decoder.decode(this.data.subarray(from, end))
      text += String.fromCharCode(byte)
    }
    return text
  }

  skipString() {
    const { data } = this
    let end = this.offset
    const near = Math.min(end + SHORT_STRING, data.length)
    while (end < near && data[end] !== 0) end++
    if (data[end] !== 0) end = data.indexOf(0, end)
    if (end < 0) throw new Error('Unterminated string in Kiwi message')
    this.offset = end + 1
  }

  /** Makes room for `size` more bytes, for a write that then moves `length` itself. */
  private reserve(size: number) {
    const needed = this.length + size
    if (needed <= this.data.length) return this.data
    const grown = new Uint8Array(Math.max(needed * 2, INITIAL_CAPACITY))
    grown.set(this.toUint8Array())
    this.data = grown
    return grown
  }

  writeByte(value: number) {
    this.reserve(1)[this.length++] = value
  }

  writeByteArray(value: Uint8Array) {
    if (!(value instanceof Uint8Array || Array.isArray(value)))
      throw new Error('Expected byte array')
    this.writeVarUint(value.length)
    this.reserve(value.length).set(value, this.length)
    this.length += value.length
  }

  writeVarUint(value: number) {
    if (value < 0 || value > MAX_UINT) throw new Error(`Outside uint range: ${value}`)
    const data = this.reserve(5)
    let rest = value >>> 0
    while (rest > 0x7f) {
      data[this.length++] = rest | 0x80
      rest >>>= 7
    }
    data[this.length++] = rest
  }

  writeVarInt(value: number) {
    if (value < MIN_INT || value > MAX_INT) throw new Error(`Outside int range: ${value}`)
    this.writeVarUint(((value << 1) ^ (value >> 31)) >>> 0)
  }

  writeVarFloat(value: number) {
    floatWord[0] = value
    const bits = bitsWord[0]
    const rotated = (bits >>> 23) | (bits << 9)
    const data = this.reserve(4)
    // An exponent of zero is zero itself or a number too small to keep.
    if ((rotated & 0xff) === 0) {
      data[this.length++] = 0
      return
    }
    for (let shift = 0; shift < 32; shift += 8) data[this.length++] = rotated >>> shift
  }

  writeVarUint64(value: bigint | string) {
    let rest = toBigInt(value)
    if (rest !== BigInt.asUintN(LONG_BITS, rest)) throw new Error(`Outside uint64 range: ${rest}`)
    for (let group = 0; group < LONG_GROUPS && rest > 0x7fn; group++) {
      this.writeByte(Number(rest & 0x7fn) | 0x80)
      rest >>= 7n
    }
    this.writeByte(Number(rest))
  }

  writeVarInt64(value: bigint | string) {
    const signed = toBigInt(value)
    if (signed !== BigInt.asIntN(LONG_BITS, signed))
      throw new Error(`Outside int64 range: ${signed}`)
    this.writeVarUint64(signed < 0n ? ~(signed << 1n) : signed << 1n)
  }

  /** UTF-8 ended by a zero byte, so the text itself cannot hold one. */
  writeString(value: string) {
    const units = value.length
    const data = this.reserve(units * MAX_BYTES_PER_UNIT + 1)
    const from = this.length
    let index = 0
    for (; index < units; index++) {
      const unit = value.charCodeAt(index)
      if (unit === 0 || unit > 0x7f) break
      data[from + index] = unit
    }
    let end = from + index
    if (index < units) {
      // A null ends a string, so one inside is left out: refusing it would make a whole document
      // impossible to save for a character nobody sees.
      const rest = value.slice(index).replaceAll('\0', '')
      end += encoder.encodeInto(rest, data.subarray(end)).written
    }
    data[end] = 0
    this.length = end + 1
  }
}
