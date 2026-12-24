/**
 * Layer values in the compact binary form the engine's graph store keeps
 * (`crates/kalka-engine/src/graph/value.rs` describes it): a tag byte, then the value's body.
 * Object keys are numbers from the store's key table, which `keys` resolves.
 */

const NULL = 0
const FALSE = 1
const TRUE = 2
const NUMBER = 3
const INT = 4
const STRING = 5
const ARRAY = 6
const OBJECT = 7
const BYTES = 8
const BIGINT = 9
const UNDEFINED = 10
const BLOB = 11
/** Stands for a missing value where several are read together. */
const UNSET = 255

/** A value the store can keep: what a layer's fields hold. */
export type GraphValue =
  | null
  | undefined
  | boolean
  | number
  | string
  | bigint
  | Uint8Array
  | readonly GraphValue[]
  | { readonly [key: string]: GraphValue }

/** Turns object keys into the store's numbers and back. */
export interface GraphKeys {
  id(name: string): number
  name(id: number): string
}

/** Texts up to this long go through a letter at a time; their length takes one byte. */
const SHORT_TEXT = 48

const textEncoder = new TextEncoder()
// A leading byte order mark is part of the text, as in the string it came from.
const textDecoder = new TextDecoder('utf-8', { ignoreBOM: true })
/** A short text's UTF-16 units while it is read, by length: `apply` takes an array of just them. */
const shortUnits = Array.from({ length: SHORT_TEXT + 1 }, (_, length) =>
  Array.from({ length }, () => 0)
)
const numberBytes = new Uint8Array(8)
const numberView = new DataView(numberBytes.buffer)

function varintWidth(value: number): number {
  let width = 1
  for (let rest = value; rest >= 0x80; rest = Math.floor(rest / 0x80)) width++
  return width
}

/** Half of a surrogate pair on its own, which UTF-8 cannot carry. */
const LONE_SURROGATE = /\p{Surrogate}/u

/** Whether `value` is an object a `{}` literal could make, all the store's objects read back as. */
function isPlainObject(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * Writes values into one buffer that grows as needed. Throws on what would not read back as it
 * was, such as a `Map` or text that is not well-formed Unicode.
 */
export class ValueWriter {
  private bytes = new Uint8Array(256)
  length = 0

  constructor(
    private readonly keys: GraphKeys,
    /** The number of a blob the store already holds, written in place of its bytes. */
    private readonly blobIndex: (bytes: Uint8Array) => number | undefined = () => undefined
  ) {}

  /** The bytes written since the last `reset`, a view valid until the next write. */
  view(): Uint8Array {
    return this.bytes.subarray(0, this.length)
  }

  reset(): void {
    this.length = 0
  }

  private reserve(count: number): void {
    if (this.length + count <= this.bytes.length) return
    const grown = new Uint8Array(Math.max(this.bytes.length * 2, this.length + count))
    grown.set(this.bytes.subarray(0, this.length))
    this.bytes = grown
  }

  private byte(value: number): void {
    this.reserve(1)
    this.bytes[this.length++] = value
  }

  private varint(value: number): void {
    let rest = value
    while (rest >= 0x80) {
      this.byte((rest % 0x80) | 0x80)
      rest = Math.floor(rest / 0x80)
    }
    this.byte(rest)
  }

  private raw(bytes: Uint8Array): void {
    this.varint(bytes.length)
    this.reserve(bytes.length)
    this.bytes.set(bytes, this.length)
    this.length += bytes.length
  }

  private text(text: string): void {
    if (this.shortASCII(text)) return
    if (LONE_SURROGATE.test(text))
      throw new TypeError('The graph store keeps well-formed text only')
    // Up to three bytes per UTF-16 unit, encoded in place after room for the longest length,
    // then moved back to sit right after the length's own bytes.
    const most = text.length * 3
    const room = varintWidth(most)
    this.reserve(most + room)
    const start = this.length
    const { written } = textEncoder.encodeInto(text, this.bytes.subarray(start + room))
    this.varint(written)
    if (this.length !== start + room)
      this.bytes.copyWithin(this.length, start + room, start + room + written)
    this.length += written
  }

  /**
   * Writes a short text of ASCII only, as ids, names and enum values are, without the calls
   * encoding takes; false, with nothing written, for any other text.
   */
  private shortASCII(text: string): boolean {
    const { length } = text
    if (length > SHORT_TEXT) return false
    this.reserve(length + 1)
    const start = this.length + 1
    for (let index = 0; index < length; index++) {
      const code = text.charCodeAt(index)
      if (code >= 0x80) return false
      this.bytes[start + index] = code
    }
    this.bytes[this.length] = length
    this.length = start + length
    return true
  }

  /** A key number, as a field list writes it before each value. */
  writeKey(key: number): void {
    this.varint(key)
  }

  /** How many entries follow, for a list whose reader cannot tell where it ends. */
  writeCount(count: number): void {
    this.varint(count)
  }

  write(value: GraphValue): void {
    if (value === null) this.byte(NULL)
    else if (value === undefined) this.byte(UNDEFINED)
    else if (value === true) this.byte(TRUE)
    else if (value === false) this.byte(FALSE)
    else if (typeof value === 'number') this.number(value)
    else if (typeof value === 'string') {
      this.byte(STRING)
      this.text(value)
    } else if (typeof value === 'bigint') {
      this.byte(BIGINT)
      this.raw(textEncoder.encode(value.toString()))
    } else if (value instanceof Uint8Array) {
      const blob = this.blobIndex(value)
      if (blob === undefined) {
        this.byte(BYTES)
        this.raw(value)
      } else {
        this.byte(BLOB)
        this.varint(blob)
      }
    } else if (Array.isArray(value)) {
      this.byte(ARRAY)
      this.varint(value.length)
      for (const item of value as readonly GraphValue[]) this.write(item)
    } else {
      if (!isPlainObject(value)) throw new TypeError('The graph store keeps plain objects only')
      const object = value as { readonly [key: string]: GraphValue }
      const keys = Object.keys(object)
      this.byte(OBJECT)
      this.varint(keys.length)
      for (const key of keys) {
        this.varint(this.keys.id(key))
        this.write(object[key])
      }
    }
  }

  private number(value: number): void {
    if (
      Number.isInteger(value) &&
      value >= -0x8000_0000 &&
      value <= 0x7fff_ffff &&
      !Object.is(value, -0)
    ) {
      this.byte(INT)
      this.varint(value >= 0 ? value * 2 : -value * 2 - 1)
      return
    }
    this.byte(NUMBER)
    numberView.setFloat64(0, value, true)
    this.reserve(8)
    this.bytes.set(numberBytes, this.length)
    this.length += 8
  }
}

/** Reads one value from `bytes` at `start`; throws on bytes that are not a value. */
export class ValueReader {
  at = 0
  private readonly view: DataView

  constructor(
    private readonly bytes: Uint8Array,
    private readonly keys: GraphKeys,
    /** The file's blobs, which values name by index: each reads as that very `Uint8Array`. */
    private readonly blobs: readonly Uint8Array[] = []
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  varint(): number {
    let value = 0
    let scale = 1
    for (;;) {
      if (this.at >= this.bytes.length) throw new Error('A graph value ends early')
      const byte = this.bytes[this.at++]
      value += (byte & 0x7f) * scale
      if (byte < 0x80) return value
      scale *= 0x80
    }
  }

  private slice(): Uint8Array {
    const length = this.varint()
    const end = this.at + length
    if (end > this.bytes.length) throw new Error('A graph value ends early')
    const part = this.bytes.subarray(this.at, end)
    this.at = end
    return part
  }

  /** A text; a short one of ASCII only without the call decoding takes, as they are many. */
  private text(): string {
    const part = this.slice()
    const { length } = part
    if (length > SHORT_TEXT) return textDecoder.decode(part)
    const units = shortUnits[length]
    for (let index = 0; index < length; index++) {
      const unit = part[index]
      if (unit >= 0x80) return textDecoder.decode(part)
      units[index] = unit
    }
    return String.fromCharCode.apply(null, units)
  }

  /** Whether the next value is missing; steps over the mark that says so. */
  skipUnset(): boolean {
    const unset = this.bytes[this.at] === UNSET
    if (unset) this.at++
    return unset
  }

  read(): GraphValue {
    const tag = this.bytes[this.at++]
    switch (tag) {
      case NULL:
        return null
      case UNDEFINED:
        return undefined
      case FALSE:
        return false
      case TRUE:
        return true
      case INT: {
        const zigzag = this.varint()
        return zigzag % 2 === 0 ? zigzag / 2 : -(zigzag + 1) / 2
      }
      case NUMBER: {
        const value = this.view.getFloat64(this.at, true)
        this.at += 8
        return value
      }
      case STRING:
        return this.text()
      case BIGINT:
        return BigInt(textDecoder.decode(this.slice()))
      case BYTES:
        return this.slice().slice()
      case BLOB: {
        const index = this.varint()
        const blob = this.blobs.at(index)
        if (!blob) throw new Error(`A graph value names blob ${index}, which is missing`)
        return blob
      }
      case ARRAY: {
        const count = this.varint()
        const items: GraphValue[] = []
        for (let index = 0; index < count; index++) items.push(this.read())
        return items
      }
      case OBJECT: {
        const count = this.varint()
        const object: Record<string, GraphValue> = {}
        for (let index = 0; index < count; index++)
          object[this.keys.name(this.varint())] = this.read()
        return object
      }
      default:
        throw new Error(`Unknown graph value tag ${String(tag)}`)
    }
  }
}
