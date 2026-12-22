interface FontAxis {
  tag: string
  min: number
  max: number
}

type Table = [tag: string, bytes: number[]]

const u16 = (...values: number[]) => values.flatMap((value) => [(value >> 8) & 0xff, value & 0xff])
const u32 = (value: number) => u16(value >>> 16, value)
const fixed = (value: number) => u32(value * 0x10000)
const ascii = (text: string) => Array.from(text, (character) => character.charCodeAt(0))

/** The parts of a font file one after another, with a directory that says where each is. */
export function fontFile(...tables: Table[]): ArrayBuffer {
  let offset = 12 + tables.length * 16
  const directory = tables.flatMap(([tag, bytes]) => {
    const record = [...ascii(tag), ...u32(0), ...u32(offset), ...u32(bytes.length)]
    offset += bytes.length
    return record
  })
  const bytes = tables.flatMap(([, table]) => table)
  return Uint8Array.from([...u16(1, 0, tables.length, 0, 0, 0), ...directory, ...bytes]).buffer
}

/** A `name` table in US English for Windows, by name number. */
export function nameTable(names: Record<number, string>): Table {
  const entries = Object.entries(names)
  let offset = 0
  const records = entries.flatMap(([id, name]) => {
    const record = u16(3, 1, 0x409, Number(id), name.length * 2, offset)
    offset += name.length * 2
    return record
  })
  const strings = entries.flatMap(([, name]) => u16(...ascii(name)))
  return ['name', [...u16(0, entries.length, 6 + entries.length * 12), ...records, ...strings]]
}

/** An `fvar` table whose named styles are the names numbered from 256 on. */
export function fvarTable(axes: FontAxis[], instances: number[][] = []): Table {
  const header = u16(1, 0, 16, 2, axes.length, 20, instances.length, 4 + axes.length * 4)
  const axisRecords = axes.flatMap(({ tag, min, max }) => [
    ...ascii(tag),
    ...[min, min, max].flatMap(fixed),
    ...u16(0, 0)
  ])
  const named = instances.flatMap((values, index) => [
    ...u16(256 + index, 0),
    ...values.flatMap(fixed)
  ])
  return ['fvar', [...header, ...axisRecords, ...named]]
}
