import type { ByteBuffer } from './byte-buffer'
import type { NativeType } from './schema'

/** How values of one type are read, passed over and written. */
export interface ValueCodec<Value> {
  read: (source: ByteBuffer) => Value
  skip: (source: ByteBuffer) => void
  write: (target: ByteBuffer, value: Value) => void
}

const readByte = (source: ByteBuffer) => source.readByte()
const skipUint = (source: ByteBuffer) => void source.readVarUint()
const skipLong = (source: ByteBuffer) => source.skipVarInt64()

/** Kiwi's built-in types. Values come from callers unchecked, so each writes what it is given. */
export const NATIVE_CODECS: {
  bool: ValueCodec<boolean>
  string: ValueCodec<string>
} & Record<'byte' | 'int' | 'uint' | 'float', ValueCodec<number>> &
  Record<'int64' | 'uint64', ValueCodec<bigint | string>> &
  Record<NativeType, unknown> = {
  bool: {
    read: (source) => Boolean(source.readByte()),
    skip: readByte,
    write: (target, value) => target.writeByte(Number(value))
  },
  byte: { read: readByte, skip: readByte, write: (target, value) => target.writeByte(value) },
  int: {
    read: (source) => source.readVarInt(),
    skip: skipUint,
    write: (target, value) => target.writeVarInt(value)
  },
  uint: {
    read: (source) => source.readVarUint(),
    skip: skipUint,
    write: (target, value) => target.writeVarUint(value)
  },
  float: {
    read: (source) => source.readVarFloat(),
    skip: (source) => source.skipVarFloat(),
    write: (target, value) => target.writeVarFloat(value)
  },
  string: {
    read: (source) => source.readString(),
    skip: (source) => source.skipString(),
    write: (target, value) => target.writeString(value)
  },
  int64: {
    read: (source) => source.readVarInt64(),
    skip: skipLong,
    write: (target, value) => target.writeVarInt64(value)
  },
  uint64: {
    read: (source) => source.readVarUint64(),
    skip: skipLong,
    write: (target, value) => target.writeVarUint64(value)
  }
}
