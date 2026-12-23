import { buildFigKiwi } from '@kalka/kiwi/fig/container'
import { parseFigKiwiContainer } from '@kalka/kiwi/fig/parse'
import { doubleBlurRadii } from '@kalka/scene-graph'

import { rewriteFigRecords } from './record-patch/message'

/** The comment Kalka gives the canvas of the archives it writes since its blurs match Figma's. */
export const FIG_CANVAS_COMMENT = 'Kalka: blurs as in Figma'

const DIRECTORY_END = 0x06054b50
const DIRECTORY_ENTRY = 0x02014b50
/** The length of the directory's end, which a comment of up to 65,535 bytes may follow. */
const DIRECTORY_END_BYTES = 22
const DIRECTORY_ENTRY_BYTES = 46
/** "Made by" version 2.0 on MS-DOS, as both of Kalka's zip writers say. Figma's says Unix. */
const KALKA_MADE_BY = 20
/** The files a `.fig` of Kalka's starts with, in this order. Windows sorts them when it zips. */
const FIRST_FILES = ['canvas.fig', 'thumbnail.png', 'meta.json']

/** Where the directory of a zip starts, or -1 for other bytes. */
function directoryStart(view: DataView): number {
  const last = view.byteLength - DIRECTORY_END_BYTES
  for (let end = last; end >= Math.max(0, last - 0xffff); end--)
    if (view.getUint32(end, true) === DIRECTORY_END) return view.getUint32(end + 16, true)
  return -1
}

/** Whether `bytes` is a zip Kalka wrote before it left `FIG_CANVAS_COMMENT` in them. */
function isOlderKalkaZip(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let entry = directoryStart(view)
  if (entry < 0) return false
  for (const file of FIRST_FILES) {
    const nameStart = entry + DIRECTORY_ENTRY_BYTES
    if (nameStart > bytes.byteLength || view.getUint32(entry, true) !== DIRECTORY_ENTRY)
      return false
    const nameLength = view.getUint16(entry + 28, true)
    const hasExtraOrComment = view.getUint32(entry + 30, true) !== 0
    if (view.getUint16(entry + 4, true) !== KALKA_MADE_BY || hasExtraOrComment) return false
    const name = bytes.subarray(nameStart, nameStart + nameLength)
    if (new TextDecoder().decode(name) !== file) return false
    entry = nameStart + nameLength
  }
  return true
}

/**
 * The canvas of an archive, with the radius of its blurs doubled when it was last saved by a
 * Kalka that drew them twice as strong as Figma. The zip alone tells: Figma keeps what Kalka
 * leaves on the records, but packs the file its own way.
 */
export function canvasWithFigmaBlurs(archive: Uint8Array, canvas: Uint8Array): Uint8Array {
  if (!isOlderKalkaZip(archive)) return canvas
  const container = parseFigKiwiContainer(canvas)
  if (!container) return canvas
  const { schemaDeflated, dataRaw, version } = container
  const data = rewriteFigRecords(
    schemaDeflated,
    dataRaw,
    ['effects', 'symbolData'],
    ({ effects, symbolData }) => doubleBlurRadii([effects, symbolData])
  )
  return data ? buildFigKiwi(schemaDeflated, data, version) : canvas
}
