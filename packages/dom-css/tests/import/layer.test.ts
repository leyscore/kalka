import { describe, expect, test } from 'bun:test'

import {
  at,
  draw,
  frame,
  line,
  rectangle,
  size,
  solid,
  words,
  type Sketch
} from '#dom-css-tests/drawing'
import { exportNode } from '#dom-css-tests/export/exported'
import {
  applyLayerStyle,
  applyLayerText,
  parseStyleDeclarations,
  type DesignElement
} from '#dom-css/import/layers'

import {
  createDefaultNode,
  SceneGraph,
  type SceneNode,
  type ShaderLayer,
  type TextListLine
} from '@kalka/scene-graph'

/** A layer as it was drawn, and as reading its own export gives it. */
interface RoundTrip {
  drawn: SceneNode
  read: SceneNode
  element: DesignElement
}

function roundTrip(graph: SceneGraph, drawn: SceneNode): RoundTrip {
  const { element } = exportNode(graph, drawn, { includeSourceIds: false })
  const read = createDefaultNode(() => drawn.id, drawn.type)
  const parent = graph.getNode(drawn.parentId ?? '')
  applyLayerStyle(graph, read, element, element.inlineStyle ?? {}, { parent })
  if (drawn.type === 'TEXT') applyLayerText(read, element)
  return { drawn, read, element }
}

/** The round trip of a layer, or of the first one inside it. */
function readBack(sketch: Sketch, inside = false): RoundTrip {
  const graph = new SceneGraph()
  const node = draw(graph, graph.getPages()[0].id, sketch)
  return roundTrip(graph, inside ? graph.getChildren(node.id)[0] : node)
}

function expectSame({ drawn, read }: RoundTrip, ...fields: (keyof SceneNode)[]): void {
  for (const field of fields) expect(read[field], field).toEqual(drawn[field])
}

describe('the export of a layer reads back as that layer', () => {
  const blur = { type: 'LAYER_BLUR' as const, radius: 4, spread: 0, visible: true }
  const row = frame(
    'Row',
    {
      ...size(300, 200),
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      itemSpacing: 8,
      strokes: [{ ...line(2, solid(0, 0, 0)), opacity: 0.5, align: 'CENTER' }],
      strokeAlign: 'CENTER',
      strokeWeight: 2,
      effects: [{ ...blur, color: solid(0, 0, 0, 0).color, offset: { x: 0, y: 0 } }],
      blendMode: 'SCREEN',
      rotation: 30
    },
    rectangle('Fills', { height: 20, layoutGrow: 1, layoutAlignSelf: 'STRETCH' })
  )

  test('with what it looks like', () => {
    const trip = readBack(row)
    expectSame(trip, 'primaryAxisSizing', 'strokes', 'strokeAlign', 'effects')
    expectSame(trip, 'blendMode', 'rotation')
    expect(trip.read.strokesIncludedInLayout).toBe(false)
  })

  test('with how it fills the one around it', () => {
    const trip = readBack(row, true)
    expectSame(trip, 'layoutGrow', 'layoutAlignSelf')
    expect(trip.read.minWidth).toBeNull()
  })

  test('with its place, which does not take it out of a layout', () => {
    const board = frame('Board', size(400, 300), rectangle('Card', at(30, 40, 100, 100)))
    const trip = readBack(board, true)
    expectSame(trip, 'x', 'y')
    expect(trip.read.layoutPositioning).toBe('AUTO')
  })

  test('with its text, and the styles of parts of it', () => {
    const red = { fontWeight: 700, fills: [solid(1, 0, 0)] }
    const trip = readBack(
      words('Text', 'Plain bold', {
        textAutoResize: 'WIDTH_AND_HEIGHT',
        textAlignHorizontal: 'JUSTIFIED',
        styleRuns: [{ start: 6, length: 4, style: red }]
      })
    )
    expectSame(trip, 'text', 'styleRuns', 'textAutoResize', 'textAlignHorizontal')
  })

  test('with its paragraphs and lists', () => {
    const plain: TextListLine = { type: 'NONE', level: 0 }
    const trip = readBack(
      words('Text', 'Intro\nOne\nNested\n\nOutro', {
        listLines: [
          plain,
          { type: 'ORDERED', level: 0 },
          { type: 'UNORDERED', level: 1 },
          plain,
          plain
        ],
        listSpacing: 4,
        paragraphIndent: 8,
        paragraphSpacing: 12,
        styleRuns: [{ start: 6, length: 3, style: { fontWeight: 700 } }]
      })
    )
    expectSame(trip, 'text', 'styleRuns', 'listLines')
    expectSame(trip, 'listSpacing', 'paragraphIndent', 'paragraphSpacing')
  })

  test('with its links, which are ones of HTML', () => {
    const hyperlink = { type: 'URL' as const, value: 'https://kalka.design' }
    const link = { hyperlink, textDecoration: 'UNDERLINE' as const }
    const styleRuns = [{ start: 6, length: 5, style: link }]
    const trip = readBack(words('Text', 'Visit Kalka', { styleRuns }))
    expect(trip.element.children[1]).toMatchObject({
      tagName: 'a',
      attrs: { href: hyperlink.value, rel: 'noopener noreferrer', target: '_blank' },
      inlineStyle: { color: 'inherit', 'text-decoration-line': 'underline' }
    })
    expectSame(trip, 'styleRuns')
  })
})

describe('an element is read', () => {
  function read(attrs: DesignElement['attrs'], resolveImage?: (source: string) => string | null) {
    const node = createDefaultNode(() => 'read', 'FRAME')
    const tagName = 'src' in attrs ? 'img' : 'div'
    const element: DesignElement = { type: 'element', tagName, attrs, children: [] }
    applyLayerStyle(new SceneGraph(), node, element, {}, { parent: undefined, resolveImage })
    return node
  }

  test('with the image that its source stands for', () => {
    const { fills } = read({ src: '../assets/images/abc.png' }, (source) =>
      source.endsWith('abc.png') ? 'abc' : null
    )
    expect(fills[0]?.imageHash).toBe('abc')
  })

  test('with the shader of its attribute', () => {
    const shader: ShaderLayer = { preset: 'warp', colors: [], speed: 0, params: {} }
    expect(read({ 'data-kalka-shader': JSON.stringify(shader) }).shader).toEqual(shader)
  })
})

test('declarations are apart where CSS has them apart, with their names as CSS compares them', () => {
  const style = 'background-image: url("a;b.png"); COLOR: red !important; --Brand: #fff; broken'
  expect(parseStyleDeclarations(style)).toEqual({
    'background-image': 'url("a;b.png")',
    color: 'red',
    '--Brand': '#fff'
  })
})
