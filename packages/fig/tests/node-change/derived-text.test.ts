import { describe, expect, spyOn, test } from 'bun:test'

import {
  buildNodeDerivedTextData,
  convertFigmaDerivedTextGlyphs,
  ExportSession,
  writeLayer,
  type DerivedTextBuildContext,
  type ShapedText
} from '#fig/node-change/index'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

// A file has where each letter of a text goes, and its outline, for who opens it without the font.

type Shaped = ShapedText['glyphs'][number]
type Saved = NonNullable<NodeChange['derivedTextData']>

const SQUARE: Shaped['commands'] = [
  { type: 'M', x: 0, y: 0 },
  { type: 'L', x: 8, y: 0 },
  { type: 'L', x: 8, y: -8 },
  { type: 'Z' }
]

function textLayer(fields: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  const size = { width: 20, height: 32, fontSize: 16 }
  const [{ id: pageId }] = graph.getPages()
  return { graph, node: graph.createNode('TEXT', pageId, { text: 'Ab c', ...size, ...fields }) }
}

/** What is written for a text that `shapeText` lays out. */
function write(
  fields: Partial<SceneNode> = {},
  shapeText: DerivedTextBuildContext['shapeText'] = () => null
) {
  const blobs: Uint8Array[] = []
  const context = { digestMap: new Map(), glyphBlobMap: new Map(), blobs, shapeText }
  const data = buildNodeDerivedTextData(textLayer(fields).node, context)
  if (!data) throw new Error('Nothing is written for the text')
  return { ...data, glyphs: data.glyphs ?? [], baselines: data.baselines ?? [], blobs }
}

describe('the layout written for a text', () => {
  const line = (firstCharacter: number, endCharacter: number, lineY: number, width: number) => ({
    firstCharacter,
    endCharacter,
    width,
    lineY,
    position: { x: 0, y: lineY + 12 },
    lineHeight: 16,
    lineAscent: 12
  })
  /** "Ab " on a line and "c" on the next, each letter with this outline. */
  const onTwoLines = (outline: Shaped['commands']): ShapedText => {
    const glyph = (firstCharacter: number, x: number, y: number, commands = outline): Shaped => ({
      firstCharacter,
      x,
      y,
      commands,
      fontSize: 16,
      advance: firstCharacter === 2 ? 4 : 8
    })
    const space = outline ? [] : outline
    return {
      glyphs: [glyph(0, 0, 12), glyph(1, 8, 12), glyph(2, 16, 12, space), glyph(3, 0, 28)],
      baselines: [line(0, 3, 0, 20), line(3, 4, 16, 8)],
      logicalIndexToCharacterOffsetMap: [0, 8, 16, 0]
    }
  }

  test('has the lines, the letters and one outline for all that look the same', () => {
    const written = write({}, () => onTwoLines(SQUARE))
    const { glyphs, blobs } = written
    expect(written.baselines).toHaveLength(2)
    expect(written.logicalIndexToCharacterOffsetMap).toEqual([0, 8, 16, 0])
    expect(glyphs.map(({ position }) => position.y)).toEqual([12, 12, 12, 28])
    // This is for a font size of 1.
    expect(glyphs[0].advance).toBe(0.5)

    const [first, second, space] = glyphs.map(({ commandsBlob = -1 }) => commandsBlob)
    expect(second).toBe(first)
    expect(blobs).toHaveLength(2)
    // A space only closes its outline, as in Figma's files.
    expect(blobs[space]).toEqual(Uint8Array.of(0))
  })

  test('can be without outlines', () => {
    const { baselines, glyphs, blobs } = write({}, () => onTwoLines(null))
    expect(baselines).toHaveLength(2)
    expect(glyphs.map(({ commandsBlob }) => commandsBlob)).toEqual(glyphs.map(() => undefined))
    expect(blobs).toEqual([])
  })

  test('is empty for a text that cannot be laid out', () => {
    expect(write()).toMatchObject({ glyphs: [], baselines: [], layoutSize: { x: 20, y: 32 } })
  })

  test('is empty with a warning when laying out fails', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const { glyphs } = write({}, () => {
        throw new Error('No layout')
      })
      expect(glyphs).toEqual([])
      expect(warn).toHaveBeenCalledTimes(1)
    } finally {
      warn.mockRestore()
    }
  })

  test('is what the file had when the letters were read from it', () => {
    const places = [
      [0, 0, 12],
      [1, 8, 12],
      [3, 2, 28]
    ]
    const derivedTextGlyphs = places.map(([firstCharacter, x, y]) => ({
      firstCharacter,
      x,
      y,
      fontSize: 16,
      commandsBlob: Uint8Array.of(0)
    }))
    const { baselines, glyphs, logicalIndexToCharacterOffsetMap } = write({ derivedTextGlyphs })
    expect(baselines).toMatchObject([
      { firstCharacter: 0, endCharacter: 3 },
      { firstCharacter: 3, endCharacter: 4, position: { x: 2, y: 28 } }
    ])
    expect(logicalIndexToCharacterOffsetMap).toEqual([0, 8, 0, 0])
    expect(glyphs.map(({ advance }) => advance)).toEqual([0.5, 0, 0])
  })

  test('names a font style as Figma does', () => {
    const { fontMetaData } = write({ fontFamily: 'Inter', fontWeight: 600 })
    expect(fontMetaData?.map(({ key }) => key.style)).toEqual(['Semi Bold'])
  })

  test('is in the record of the layer, with its outlines in the file', () => {
    const { graph, node } = textLayer({ text: 'A' })
    const blobs: Uint8Array[] = []
    const shaped: ShapedText = {
      glyphs: [{ commands: SQUARE, x: 0, y: 15, fontSize: 16, firstCharacter: 0, advance: 10 }],
      baselines: [{ ...line(0, 1, 0, 10), position: { x: 0, y: 15 } }],
      logicalIndexToCharacterOffsetMap: [0]
    }
    const page = { sessionID: 1, localID: 1 }
    const [{ derivedTextData }] = writeLayer(
      new ExportSession(
        graph,
        blobs,
        { value: 2 },
        {
          fontDigestMap: new Map([['Inter|Regular', Uint8Array.of(1, 2, 3)]]),
          glyphBlobMap: new Map(),
          runtime: { shapeText: () => shaped }
        }
      ),
      node,
      page,
      0
    )
    expect(derivedTextData?.glyphs).toHaveLength(1)
    expect(derivedTextData?.baselines).toMatchObject([{ position: { y: 15 } }])
    expect(blobs).toHaveLength(1)
  })
})

describe('the letters read from a file', () => {
  const outlines = [Uint8Array.of(0)]
  const read = (data: Saved, text: string) => convertFigmaDerivedTextGlyphs(data, outlines, text)

  /** All the letters on one line, 7 apart. Figma saves an offset for each, and no more. */
  function onOneLine(text: string, { y = 16, lineHeight = 16, extraOffsets = 0 } = {}): Saved {
    const xs = Array.from({ length: text.length + extraOffsets }, (_, index) => index * 7)
    return {
      baselines: [
        {
          firstCharacter: 0,
          endCharacter: text.length - 1,
          position: { x: 0, y: lineHeight },
          width: 230,
          lineHeight,
          lineAscent: lineHeight - 2.6
        }
      ],
      glyphs: xs.slice(0, text.length).map((x, firstCharacter) => ({
        commandsBlob: 0,
        position: { x, y },
        fontSize: 13,
        firstCharacter,
        advance: 0.5,
        rotation: 0
      })),
      logicalIndexToCharacterOffsetMap: xs
    }
  }

  test('are those of Figma, and go back to a file as wide as they were', () => {
    const text = 'Table item'
    const letters = read(onOneLine(text), text)
    expect(letters).toHaveLength(text.length)
    expect(letters.at(-1)?.advance).toBe(6.5)
    const { glyphs } = write({ text, derivedTextGlyphs: letters })
    expect(glyphs.at(-1)?.advance).toBe(0.5)
  })

  // Kalka once wrote texts without laying them out: on one line, with an offset for their end, and
  // letters right at the foot of the line.
  test('are none if Kalka had put them all on a line without looking', () => {
    const text = 'A sentence long enough that it has to wrap onto a second line.'
    expect(read(onOneLine(text, { extraOffsets: 1 }), text)).toEqual([])
  })

  test('are kept if Kalka only wrote again those of Figma', () => {
    const text = 'Table item'
    const rewritten = onOneLine(text, { y: 15.09, lineHeight: 20, extraOffsets: 1 })
    expect(read(rewritten, text)).toHaveLength(text.length)
  })

  test('are none if one of them has no outline', () => {
    const data = onOneLine('Hi')
    delete data.glyphs?.[1].commandsBlob
    expect(read(data, 'Hi')).toEqual([])
  })
})
