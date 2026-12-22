import { beforeAll, describe, expect, test } from 'bun:test'

import { documentOf } from '#fig-tests/helpers/records'
import {
  FIG_PACKAGE_STATUS,
  figArchiveMetaJSON,
  parseFigBuffer,
  readFigArchiveMeta,
  readFigContainer,
  renameFigArchive,
  writeFigArchive,
  writeFigContainer
} from '#fig/index'
import { deflateSync } from 'fflate'

import {
  createNodeChangesMessage,
  encodeMessage,
  getSchemaBytes,
  initCodec
} from '@kalka/kiwi/fig/codec'

const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3)
const PICTURE = Uint8Array.of(9, 8, 7)
// What another program than Figma, such as an old Kalka, has put there.
const FOREIGN_META = '{"version":1,"app":"Kalka"}'

beforeAll(() => initCodec())

test('the package says what it can do', () => {
  expect(FIG_PACKAGE_STATUS).toBe('document-reader')
})

/** The two parts of the message of an empty document. */
const emptyDocument = () => ({
  schemaDeflated: deflateSync(getSchemaBytes()),
  data: encodeMessage(createNodeChangesMessage(0, 0, documentOf([])))
})

function archiveWith(metaJSON: string) {
  const { schemaDeflated, data: kiwiData } = emptyDocument()
  const images = [{ name: 'images/hash', data: PICTURE }]
  return writeFigArchive({ schemaDeflated, kiwiData, thumbnailPNG: PNG, metaJSON, images })
}
const read = (bytes: Uint8Array) => parseFigBuffer(bytes.slice().buffer)

describe('an archive', () => {
  test('is read with its records, its pictures and what describes it', () => {
    const { nodeChanges, ...rest } = read(archiveWith('{}'))
    expect(nodeChanges.map(({ type }) => type)).toEqual(['DOCUMENT', 'CANVAS'])
    expect(rest).toMatchObject({
      images: [['hash', PICTURE]],
      thumbnailPNG: PNG,
      metaJSON: '{}'
    })
  })

  test('can be given another name, and keeps all that Kalka does not know', () => {
    const meta = (name: string) =>
      `{"client_meta":{"later_field":1},"file_name":"${name}","extra":true}`
    const before = archiveWith(meta('Before'))
    const renamed = renameFigArchive(before, 'After')
    if (!renamed) throw new Error('The archive was not renamed')
    expect(read(renamed)).toMatchObject({ metaJSON: meta('After'), images: [['hash', PICTURE]] })
    expect(renameFigArchive(before, 'Before')).toBe(before)
  })

  test('without the description Figma gives cannot be given another', () => {
    expect(renameFigArchive(archiveWith(FOREIGN_META), 'After')).toBeNull()
  })
})

describe('the description of an archive', () => {
  // Figma saved this for a page with a rectangle on a background of #1E1E1E.
  const SAVED_BY_FIGMA =
    '{"client_meta":{"background_color":{"r":0.11764705926179886,"g":0.11764705926179886,' +
    '"b":0.11764705926179886,"a":1},"thumbnail_size":{"width":400,"height":357},' +
    '"render_coordinates":{"x":49,"y":3,"width":345,"height":308}},' +
    '"file_name":"OP-capture-test","developer_related_links":[],' +
    '"exported_at":"2026-10-13T06:25:07.134Z"}'

  test('is written to the letter as Figma does', () => {
    const [r, g, b] = [30 / 255, 30 / 255, 30 / 255]
    const written = figArchiveMetaJSON({
      fileName: 'OP-capture-test',
      exportedAt: new Date(Date.UTC(2026, 9, 13, 6, 25, 7, 134)),
      backgroundColor: { r, g, b, a: 1 },
      renderCoordinates: { x: 49, y: 3, width: 345, height: 308 },
      thumbnailSize: { width: 400, height: 357 }
    })
    expect(written).toBe(SAVED_BY_FIGMA)
  })

  test('is told from that of another program', () => {
    const known = [SAVED_BY_FIGMA, FOREIGN_META].map((meta) => readFigArchiveMeta(meta).success)
    expect(known).toEqual([true, false])
  })
})

describe('the file that an archive holds', () => {
  test('is read as it was written', () => {
    const parts = { schemaDeflated: Uint8Array.of(1, 2, 3), dataRaw: Uint8Array.of(4, 5, 6) }
    const bytes = writeFigContainer(parts)
    const container = readFigContainer(bytes, { fileName: 'card.fig' })
    expect(container).toMatchObject(parts)
    expect(container.source?.fileName).toBe('card.fig')
    expect(container.source?.bytes).toBe(bytes)
  })

  test('has to begin as such', () => {
    expect(() => readFigContainer(PICTURE)).toThrow('Invalid fig-kiwi')
  })

  // Old files are only that, with their thumbnail at the end after its length.
  test('can be the whole of an old file', () => {
    const { schemaDeflated, data: dataRaw } = emptyDocument()
    const container = writeFigContainer({ schemaDeflated, dataRaw }, { version: 1 })
    const length = new Uint8Array(Uint32Array.of(PNG.length).buffer)
    const { nodeChanges, ...rest } = read(Uint8Array.of(...container, ...length, ...PNG))
    expect(nodeChanges).toHaveLength(2)
    expect(rest).toMatchObject({
      figKiwiVersion: 1,
      images: [],
      thumbnailPNG: PNG,
      metaJSON: null
    })
  })
})
