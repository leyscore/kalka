import { beforeAll, expect, test } from 'bun:test'

import { readFixtureArrayBuffer } from '#core-tests/helpers/fig/fixtures'

import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { initCodec } from '@kalka/core/kiwi'
import { parseFigBuffer } from '@kalka/fig'
import { SceneGraph, type DerivedTextGlyph, type SceneNode } from '@kalka/scene-graph'

import { calibratePathTextLayout } from '#core/text/path/layout'
import { reflowPathTextGlyphs } from '#core/text/path/layout'
import { encodeVectorNetworkBlob } from '#core/vector'

const still = { x: 0, y: 0 }
const line = {
  vertices: [still, { x: 100, y: 0 }],
  segments: [{ start: 0, end: 1, tangentStart: still, tangentEnd: still }],
  regions: []
}
const box = { x: 100, y: 100 }

/** The outline of a unit square: a command byte, then a point, for each corner. */
function square(): Uint8Array {
  const corners = [
    [1, 0, 0],
    [2, 1, 0],
    [2, 1, 1],
    [2, 0, 1]
  ]
  const outline = new DataView(new ArrayBuffer(corners.length * 9 + 1))
  corners.forEach(([command, x, y], index) => {
    outline.setUint8(index * 9, command)
    outline.setFloat32(index * 9 + 1, x, true)
    outline.setFloat32(index * 9 + 5, y, true)
  })
  return new Uint8Array(outline.buffer)
}

function onLine(glyph: Partial<DerivedTextGlyph>, start = { tValue: 0, forward: true }) {
  const graph = new SceneGraph()
  const node = graph.createNode('TEXT', graph.getPages()[0].id, {
    text: 'A',
    width: 100,
    height: 100,
    textPathData: { network: line, normalizedSize: box, ...start },
    derivedTextGlyphs: [
      { commandsBlob: square(), x: 10, y: 20, fontSize: 40, rotation: 0, ...glyph }
    ]
  })
  return { graph, node }
}

/** The one record of text on a path in the file `graph` is saved to. */
async function savedRecord(graph: SceneGraph) {
  const { nodeChanges, blobs } = parseFigBuffer((await exportFigFile(graph)).slice().buffer)
  const record = nodeChanges.find(({ type }) => type === 'TEXT_PATH')
  if (!record) throw new Error('No text on a path')
  return { record, blobs }
}

beforeAll(initCodec)

// Figma's glyphs have a rotation but no scale: only their outline can carry it.
test('a letter squashed by resizing is saved with a squashed outline', async () => {
  const { graph } = onLine({ rotation: Math.PI / 2, scaleX: 0.5, scaleY: 1 })
  const { record, blobs } = await savedRecord(graph)
  const outline = blobs[record.derivedTextData?.glyphs?.[0].commandsBlob ?? -1]
  const corner = new DataView(outline.buffer, outline.byteOffset + 2 * 9)

  // Turned a quarter, the letter is squashed along its own height.
  expect(corner.getFloat32(1, true)).toBeCloseTo(1, 4)
  expect(corner.getFloat32(5, true)).toBeCloseTo(0.5, 4)
})

test('the path Figma saved, and where the text starts on it, are written back', async () => {
  const start = { tValue: 0.25, forward: false }
  const { graph, node } = onLine({}, start)
  const path = encodeVectorNetworkBlob(line)
  const { source } = node
  const rawNodeFields = {
    vectorData: { vectorNetworkBlob: { __kalkaFigmaBlob: path }, normalizedSize: box },
    textPathStart: start
  }
  graph.setNodeFieldsRaw(node.id, {
    source: { ...source, fig: { ...source.fig, rawNodeFields } } as SceneNode['source']
  })

  const { record, blobs } = await savedRecord(graph)
  const { vectorNetworkBlob } = record.vectorData as { vectorNetworkBlob: number }

  expect(record).toMatchObject({ textPathStart: start, vectorData: { normalizedSize: box } })
  expect(blobs[vectorNetworkBlob]).toEqual(path)
})

test('a real file: text around a circle is read as text and written as text on a path', async () => {
  const graph = await parseFigFile(readFixtureArrayBuffer('circle-text.fig'))
  const named = (name: string) => [...graph.getAllNodes()].filter((node) => node.name === name)
  const [text] = named('ArnoCoenen.art')

  expect(text.type).toBe('TEXT')
  expect(text.text).toContain('ArnoCoenen')
  expect(text.textPathData).not.toBeNull()
  expect(text.derivedTextGlyphs?.some(({ rotation }) => rotation)).toBeTrue()
  expect(text.strokeGeometry).not.toBeEmpty()
  const logo = named('ArnoIcon').find(({ type }) => type === 'VECTOR')
  expect(logo?.fillGeometry).not.toBeEmpty()

  const { record } = await savedRecord(graph)
  expect(record.name).toBe('ArnoCoenen.art')
  expect(record.strokeGeometry).not.toBeEmpty()
  expect(record.derivedTextData?.glyphs?.some(({ rotation }) => rotation)).toBeTrue()
})

// The file still holds the outlines Figma drew around the old letters: they must not come back.
test('a real file: text shrunk along its circle is written where its letters now are', async () => {
  const graph = await parseFigFile(readFixtureArrayBuffer('circle-text.fig'))
  const text = [...graph.getAllNodes()].find(({ name }) => name === 'ArnoCoenen.art')
  const { textPathData: path, textPathBox: before, derivedTextGlyphs: letters } = text ?? {}
  if (!text || !path || !before || !letters) throw new Error('No text on a path')
  const [x, y, width, height] = [before.x, before.y, before.width, before.height].map(
    (side) => side / 2
  )
  const layout = calibratePathTextLayout(letters, path, before)
  const smaller = layout && reflowPathTextGlyphs(letters, path, layout, { x, y, width, height })
  if (!smaller) throw new Error('The text does not follow its path')
  expect(smaller.some((letter, index) => Math.abs(letter.x - letters[index].x) > 1)).toBeTrue()
  graph.preserveSourceMetadataDuring(() => {
    graph.updateNode(text.id, {
      strokeGeometry: [],
      textPathBox: { x, y, width, height },
      derivedTextGlyphs: smaller
    })
  })
  expect(graph.getNode(text.id)?.source.fig.rawNodeFields).toHaveProperty('strokeGeometry')

  const { record } = await savedRecord(graph)

  expect(record.strokeGeometry).toBeUndefined()
  const places = record.derivedTextData?.glyphs?.map(({ position }) => position) ?? []
  expect(places).toHaveLength(smaller.length)
  const off = places.map((place, index) =>
    Math.hypot((place?.x ?? NaN) - smaller[index].x, (place?.y ?? NaN) - smaller[index].y)
  )
  expect(Math.max(...off)).toBeLessThan(0.01)
  // What it takes to follow the path again is still there.
  expect(record).toMatchObject({ vectorData: expect.anything(), textPathStart: expect.anything() })
})
