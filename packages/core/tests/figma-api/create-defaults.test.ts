import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'

import { type Kind, paint, Script } from './helpers/script'

// Recorded with the same script in Figma desktop 126: new layers from the plugin API and from the
// drawing tools start alike.

const WHITE = [1, 1, 1]
const GREY = [0.85, 0.85, 0.85]
const BLACK = [0, 0, 0]

type Paint = { type: string; color?: { r: number; g: number; b: number } }

/** The colours of solid paints, to two digits. */
const colors = (paints: readonly Paint[]) =>
  paints.map(({ type, color }) => {
    if (type !== 'SOLID' || !color) return type
    return [color.r, color.g, color.b].map((channel) => Math.round(channel * 100) / 100)
  })

/** The colours of the fills, then of the strokes. */
const look = ({ fills, strokes }: { fills: readonly Paint[]; strokes: readonly Paint[] }) => [
  colors(fills),
  colors(strokes)
]

describe('a layer from a script', () => {
  test.each<[Kind, number[][], number[][]]>([
    ['FRAME', [WHITE], []],
    ['COMPONENT', [WHITE], []],
    ['RECTANGLE', [GREY], []],
    ['ELLIPSE', [GREY], []],
    ['POLYGON', [GREY], []],
    ['STAR', [GREY], []],
    ['LINE', [], [BLACK]],
    ['VECTOR', [], [BLACK]],
    ['SECTION', [WHITE], [WHITE]]
  ])('%s: fills %j, strokes %j', (kind, fills, strokes) => {
    expect(look(new Script().draw(kind))).toEqual([fills, strokes])
  })

  test.each<Kind>(['LINE', 'VECTOR', 'RECTANGLE'])('%s has 1 px strokes', (kind) => {
    const layer = new Script().draw(kind)
    expect(layer.strokeWeight).toBe(1)
    Reflect.set(layer, 'strokes', [paint(1, 0, 0)])
    expect(layer.strokeWeight).toBe(1)
  })

  test('a line is 100 px long, with no height', () => {
    const { width, height } = new Script().draw('LINE')
    expect([width, height]).toEqual([100, 0])
  })

  test('a section is 496 px square with a faint outline, and dark in the dark theme', () => {
    const figma = new Script()
    const section = figma.draw('SECTION')
    expect(section).toMatchObject({ width: 496, height: 496, cornerRadius: 2 })
    expect(section).toMatchObject({ strokeAlign: 'INSIDE', strokes: [{ opacity: 0.1 }] })
    // Figma fills a section #444444 in its dark theme.
    figma.theme = 'dark'
    expect(colors(figma.draw('SECTION').fills)).toEqual([[0.27, 0.27, 0.27]])
  })
})

describe('a layer from the drawing tools', () => {
  let editor: ReturnType<typeof createEditor>
  beforeEach(() => void (editor = createEditor()))
  afterEach(() => editor.dispose())

  function draw(kind: 'FRAME' | 'LINE' | 'RECTANGLE', inside = editor.state.currentPageId) {
    const id = editor.createShape(kind, 0, 0, 100, kind === 'LINE' ? 0 : 100, inside)
    const layer = editor.graph.getNode(id)
    if (!layer) throw new Error(`No ${kind}`)
    return layer
  }

  test('looks the same as one from a script', () => {
    expect(look(draw('FRAME'))).toEqual([[WHITE], []])
    expect(draw('FRAME').clipsContent).toBe(true)
    expect(look(draw('LINE'))).toEqual([[], [BLACK]])
    expect(draw('LINE').strokes[0]?.weight).toBe(1)
  })

  test('has its own copy of the paints', () => {
    const [first, second] = [draw('RECTANGLE'), draw('RECTANGLE')]
    expect(colors(second.fills)).toEqual([GREY])
    expect(second.fills[0].color).not.toBe(first.fills[0].color)
  })

  test('is a white line straight on a dark page, and a black one in a frame', () => {
    editor.state.pageColor = { r: 0.12, g: 0.12, b: 0.12, a: 1 }
    expect(colors(draw('LINE').strokes)).toEqual([WHITE])
    expect(colors(draw('LINE', draw('FRAME').id).strokes)).toEqual([BLACK])
  })
})
