/** One axis of a variable font, with the values it goes between. */
export interface FontAxis {
  tag: string
  min: number
  max: number
}

/** A named style of a variable font, such as SF Pro's Medium at `wght` 510. */
interface NamedInstance {
  nameId: number
  /** The value of each axis, in the order of the font's axes. */
  values: number[]
}

export interface FontVariations {
  axes: FontAxis[]
  instances: NamedInstance[]
}

// Sizes and places of what is read, in bytes, from the OpenType specification.
const DIRECTORY = { header: 12, record: 16 }
const NAMES = { header: 6, record: 12 }
const FVAR_HEADER = 16
const AXIS_SIZE = 20
const FIXED_SIZE = 4

const MAC = 1
const WINDOWS = 3
const US_ENGLISH = 0x409

/** Reads the tables of a TrueType or OpenType file. Damaged tables read as missing. */
export class SfntFile {
  readonly #view: DataView

  constructor(data: ArrayBuffer) {
    this.#view = new DataView(data)
  }

  /** A table's bytes, or null when the font has none. */
  table(tag: string): DataView | null {
    const file = this.#view
    if (file.byteLength < DIRECTORY.header) return null
    const count = file.getUint16(4)
    for (let index = 0; index < count; index++) {
      const record = DIRECTORY.header + index * DIRECTORY.record
      if (record + DIRECTORY.record > file.byteLength) return null
      if (tagAt(file, record) !== tag) continue
      const [offset, length] = [file.getUint32(record + 8), file.getUint32(record + 12)]
      return offset + length <= file.byteLength
        ? new DataView(file.buffer, file.byteOffset + offset, length)
        : null
    }
    return null
  }

  /** One of the font's names by its number, in US English when it is written in it. */
  name(id: number): string | null {
    const names = this.table('name')
    if (!names || names.byteLength < NAMES.header) return null
    const count = names.getUint16(2)
    const strings = names.getUint16(4)
    if (NAMES.header + count * NAMES.record > names.byteLength) return null
    let found: string | null = null
    for (let index = 0; index < count; index++) {
      const record = NAMES.header + index * NAMES.record
      const [platform, , language, nameId, length, offset] = Array.from({ length: 6 }, (_, field) =>
        names.getUint16(record + field * 2)
      )
      if (nameId !== id || strings + offset + length > names.byteLength) continue
      const text = new Uint8Array(names.buffer, names.byteOffset + strings + offset, length)
      if (platform === WINDOWS) {
        const decoded = decode(text, 2)
        if (language === US_ENGLISH) return decoded
        found ??= decoded
      } else if (platform === MAC) found ??= decode(text, 1)
    }
    return found
  }

  /** The axes of a variable font and its named styles; null for a static font. */
  variations(): FontVariations | null {
    const table = this.table('fvar')
    if (!table || table.byteLength < FVAR_HEADER) return null
    const [start, , axisCount, axisSize, instanceCount, instanceSize] = [4, 6, 8, 10, 12, 14].map(
      (offset) => table.getUint16(offset)
    )
    if (axisSize < AXIS_SIZE || start + axisCount * axisSize > table.byteLength) return null
    const axes = Array.from({ length: axisCount }, (_, index) => {
      const axis = start + index * axisSize
      return {
        tag: tagAt(table, axis),
        min: fixedAt(table, axis + 4),
        max: fixedAt(table, axis + 12)
      }
    })

    const firstInstance = start + axisCount * axisSize
    const readable =
      instanceSize >= FIXED_SIZE * (axisCount + 1) &&
      firstInstance + instanceCount * instanceSize <= table.byteLength
    const instances = Array.from({ length: readable ? instanceCount : 0 }, (_, index) => {
      const instance = firstInstance + index * instanceSize
      return {
        nameId: table.getUint16(instance),
        values: axes.map((_axis, axis) => fixedAt(table, instance + FIXED_SIZE * (axis + 1)))
      }
    })
    return { axes, instances }
  }
}

function decode(bytes: Uint8Array, unitSize: 1 | 2): string {
  let text = ''
  for (let index = 0; index + unitSize <= bytes.length; index += unitSize)
    text += String.fromCharCode(
      unitSize === 1 ? bytes[index] : bytes[index] * 0x100 + bytes[index + 1]
    )
  return text
}

const tagAt = (view: DataView, offset: number) =>
  decode(new Uint8Array(view.buffer, view.byteOffset + offset, 4), 1)

/** A 16.16 fixed-point number. */
const fixedAt = (view: DataView, offset: number) => view.getInt32(offset) / 0x10000
