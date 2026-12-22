import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'

import { BLUE, INK, RED, solid } from '#core-tests/helpers/canvas/stage'
import { FIXTURES } from '#core-tests/helpers/paths'
import { ImportedSVG, outline } from '#core-tests/helpers/svg-import'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { FigmaAPI } from '#core/figma-api'
import { renderNodesToSVG } from '#core/io/formats/svg/export'
import { SVGDrawing } from '#core/io/formats/svg/import'

const BLOCK = '<rect width="10" height="10"/>'

/** What a layer is painted with: its fill, or its stroke when it has no fill. */
const paint = (layer: SceneNode) => (layer.fills[0] ?? layer.strokes[0]).color

/** A layer's box, rounded past what adding up transforms can leave. */
const box = ({ x, y, width, height }: SceneNode) =>
  [x, y, width, height].map((value) => Number(value.toFixed(4)))

// Figma builds the same layers from the same markup, whether pasted or read by its plugin API.
describe('the layers a drawing becomes', () => {
  test('a vector per shape and a group per <g>, named by their ids', () => {
    const drawing = new ImportedSVG(`
      <circle id="sun" cx="80" cy="20" r="10"/>
      <g id="house">
        <path id="roof" d="M10 50L30 30L50 50Z"/>
        <g><rect x="15" y="50" width="30" height="40"/></g>
      </g>`)
    expect(drawing.outline()).toBe(
      outline(`
        VECTOR sun 70 10 20 20
        GROUP house 10 30 40 60
          VECTOR roof 10 30 40 20
          GROUP Group 15 50 30 40
            VECTOR Vector 15 50 30 40`)
    )
  })

  test('shapes painted alike stay layers of their own', () => {
    const drawing = new ImportedSVG(BLOCK + '<rect x="20" width="10" height="10"/>')
    expect(drawing.drawn().map(box)).toEqual([
      [0, 0, 10, 10],
      [20, 0, 10, 10]
    ])
  })

  test('a drawing from an image tracer keeps every path it has', async () => {
    const file = await readFile(`${FIXTURES}/vectorize/euro_shield.recraft.svg`, 'utf8')
    const graph = new SceneGraph()
    const root = SVGDrawing.read(file)?.addTo(graph, { parentId: graph.getPages()[0].id })
    const types = graph.getChildren(root?.id ?? '').map(({ type }) => type)
    expect(types).toEqual(Array.from(file.matchAll(/<path\b/g), () => 'VECTOR'))
    expect(types).not.toBeEmpty()
  })

  test('the order they are painted in is kept, stroked or filled', () => {
    const drawing = new ImportedSVG(`
      <rect width="9" height="9" fill="red"/>
      <path d="M0 20H100" fill="none" stroke="black" stroke-width="3"/>
      <rect y="30" width="9" height="9" fill="blue"/>`)
    const [below, middle, above] = drawing.drawn()
    expect([below, middle, above].map(paint)).toEqual([RED, INK, BLUE])
    expect([below, middle, above].map(({ y }) => y)).toEqual([0, 20, 30])
    expect(middle).toMatchObject({ fills: [], strokes: [{ weight: 3 }] })
    expect(below.strokes).toEqual([])
  })

  test('groups with nothing in them are left out', () => {
    expect(new ImportedSVG(`<g id="none"><g/></g><g id="some">${BLOCK}</g>`).outline()).toBe(
      outline(`
        GROUP some 0 0 10 10
          VECTOR Vector 0 0 10 10`)
    )
  })

  test('polygons and polylines are filled, closed or not', () => {
    const points = '10,10 40,40 70,10'
    const drawing = new ImportedSVG(`<polygon points="${points}"/><polyline points="${points}"/>`)
    expect(drawing.drawn().map(({ vectorNetwork }) => vectorNetwork?.regions.length)).toEqual([
      1, 1
    ])
  })
})

describe('the layer that holds a drawing', () => {
  test('is a white frame of the size of the drawing, that clips', () => {
    const { root } = new ImportedSVG(BLOCK, 'viewBox="0 0 200 120"')
    expect(root).toMatchObject({ type: 'FRAME', name: 'Frame', width: 200, height: 120 })
    expect(root.clipsContent).toBe(true)
    expect(root.fills).toEqual([solid({ r: 1, g: 1, b: 1, a: 1 })])
  })

  test('has the id of the drawing, and its width and height without a view box', () => {
    const { root } = new ImportedSVG(BLOCK, 'id="badge" width="48" height="32"')
    expect(root).toMatchObject({ type: 'FRAME', name: 'badge', width: 48, height: 32 })
  })

  test('is a group around the shapes when the drawing has no size', () => {
    const drawing = new ImportedSVG(
      `<g>${BLOCK}</g><rect x="30" y="50" width="20" height="20" opacity="0.5"/>`,
      ''
    )
    expect(drawing.root).toMatchObject({ type: 'GROUP', name: 'Group', width: 50, height: 70 })
    expect(drawing.outline()).toBe(
      outline(`
        GROUP Group 0 0 10 10
          VECTOR Vector 0 0 10 10
        VECTOR Vector 30 50 20 20 at 50%`)
    )
  })

  test.each([
    ['an XML declaration', '<?xml version="1.0" encoding="UTF-8"?>\n'],
    [
      'a byte order mark and a doctype',
      '\uFEFF<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "svg11.dtd">\n'
    ],
    ['a comment and entities', '<!-- An editor --><!DOCTYPE svg [ <!ENTITY a "b"> ]>\n']
  ])('is found after %s', (_, prolog) => {
    const graph = new SceneGraph()
    const file = `${prolog}<svg viewBox="0 0 40 20">${BLOCK}</svg>`
    const root = SVGDrawing.read(file)?.addTo(graph, { parentId: graph.getPages()[0].id })
    expect(root).toMatchObject({ width: 40, height: 20 })
    expect(graph.getChildren(root?.id ?? '')).toHaveLength(1)
  })
})

describe('where shapes go', () => {
  test('through the transforms of every group around them', () => {
    const drawing = new ImportedSVG(
      `<g transform="translate(40 30)"><g transform="scale(2)" opacity="0.25">${BLOCK}</g></g>`
    )
    expect(drawing.outline()).toBe(
      outline(`
        GROUP Group 40 30 20 20
          GROUP Group 40 30 20 20 at 25%
            VECTOR Vector 40 30 20 20`)
    )
  })

  test.each([
    ['centered at one scale', '', [0, 50, 200, 100]],
    ['stretched', 'preserveAspectRatio="none"', [0, 0, 200, 200]]
  ])('a view box of another shape is %s', (_, fit, expected) => {
    const size = `width="200" height="200" viewBox="0 0 100 50" ${fit}`
    const [shape] = new ImportedSVG('<rect width="100" height="50"/>', size).drawn()
    expect(box(shape)).toEqual(expected)
  })

  test('a <use> draws what it points to at its place, painted its way and unnamed', () => {
    const drawing = new ImportedSVG(`
      <defs><path id="tile" d="M0 0H10V10H0Z"/></defs>
      <use href="#tile" x="20" y="30" style="fill: blue"/>
      <use xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="#tile" x="50" fill="red"/>`)
    expect(drawing.outline()).toBe(
      outline(`
        VECTOR Vector 20 30 10 10
        VECTOR Vector 50 0 10 10`)
    )
    expect(drawing.drawn().map(paint)).toEqual([BLUE, RED])
  })
})

describe('clip paths', () => {
  const CIRCLE = '<clipPath id="round"><circle cx="50" cy="50" r="40"/></clipPath>'
  const PAGE = '<rect width="100" height="100" fill="red"/>'

  test('become a mask, in a group with the shape they clip and nothing else', () => {
    const clipped = '<rect id="photo" width="100" height="100" clip-path="url(#round)"/>'
    expect(new ImportedSVG(CIRCLE + clipped + BLOCK).outline()).toBe(
      outline(`
        GROUP Clip path group 10 10 80 80
          GROUP round 10 10 80 80 VECTOR mask
            VECTOR Vector 10 10 80 80
          VECTOR photo 0 0 100 100
        VECTOR Vector 0 0 10 10`)
    )
  })

  test('clip a group whole, which keeps its name and opacity', () => {
    const two = `<clipPath id="two">
      <rect x="10" y="10" width="80" height="80"/><use href="#dot"/>
    </clipPath>`
    const drawing = new ImportedSVG(`<defs><circle id="dot" cx="5" cy="5" r="5"/></defs>
      <g id="art" clip-path="url(#two)" opacity="0.5"><defs>${two}</defs>${PAGE}${BLOCK}</g>`)
    expect(drawing.outline()).toBe(
      outline(`
        GROUP Clip path group 0 0 90 90
          GROUP two 0 0 90 90 VECTOR mask
            VECTOR Vector 10 10 80 80
            VECTOR Vector 0 0 10 10
          GROUP art 0 0 100 100 at 50%
            VECTOR Vector 0 0 100 100
            VECTOR Vector 0 0 10 10`)
    )
  })

  test('clip what a <use> inside them draws', () => {
    const drawing = new ImportedSVG(
      `${CIRCLE}<defs><path id="page" d="M0 0H100V100H0Z"/></defs>
      <g clip-path="url(#round)"><use href="#page" fill="red"/></g>`
    )
    const [mask, content] = drawing.layers(drawing.layers()[0])
    expect(mask).toMatchObject({ isMask: true, name: 'round' })
    expect(drawing.drawn(content).map(paint)).toEqual([RED])
  })

  test('nest, the outer one around the inner', () => {
    const inner = '<clipPath id="small"><rect x="30" y="30" width="20" height="20"/></clipPath>'
    const shape = PAGE.replace('/>', ' clip-path="url(#small)"/>')
    const drawing = `${CIRCLE}${inner}<g clip-path="url(#round)">${shape}</g>`
    expect(new ImportedSVG(drawing).outline()).toBe(
      outline(`
        GROUP Clip path group 10 10 80 80
          GROUP round 10 10 80 80 VECTOR mask
            VECTOR Vector 10 10 80 80
          GROUP Group 30 30 20 20
            GROUP Clip path group 30 30 20 20
              GROUP small 30 30 20 20 VECTOR mask
                VECTOR Vector 30 30 20 20
              VECTOR Vector 0 0 100 100`)
    )
  })

  test('measured by the shape’s box cover the same part of each shape', () => {
    const drawing = new ImportedSVG(`
      <clipPath id="half" clipPathUnits="objectBoundingBox"><rect width="0.5" height="1"/></clipPath>
      <rect x="20" y="10" width="60" height="80" clip-path="url(#half)"/>
      <rect x="120" y="20" width="40" height="60" clip-path="url(#half)"/>`)
    const masks = drawing.outline().match(/GROUP half .*/g)
    expect(masks).toEqual([
      'GROUP half 20 10 30 80 VECTOR mask',
      'GROUP half 120 20 20 60 VECTOR mask'
    ])
  })
})

describe('paints', () => {
  test('take the opacity set for fills and strokes, on the shape or around it', () => {
    const [shape] = new ImportedSVG(`<g fill-opacity="0.25">
      <rect width="9" height="9" fill="blue" stroke="red" stroke-opacity="0.5"/></g>`).drawn()
    expect(shape.fills).toEqual([{ ...solid(BLUE), opacity: 0.25 }])
    expect(shape.strokes[0]).toMatchObject({ color: RED, opacity: 0.5, weight: 1 })
  })

  test('a gradient shared by shapes spans each of them', () => {
    const stops = '<stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/>'
    const drawing = new ImportedSVG(`<linearGradient id="fade">${stops}</linearGradient>
      <g fill="url(#fade)">${BLOCK}<rect x="50" width="50" height="20"/></g>`)
    const across = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0.5 }
    for (const { fills } of drawing.drawn()) {
      expect(fills).toHaveLength(1)
      expect(fills[0].type).toBe('GRADIENT_LINEAR')
      expect(fills[0].gradientStops).toEqual([
        { position: 0, color: RED },
        { position: 1, color: BLUE }
      ])
      for (const [key, value] of Object.entries(across)) {
        expect(fills[0].gradientTransform).toHaveProperty(key, expect.closeTo(value, 6))
      }
    }
    const { graph, root } = drawing
    const file = renderNodesToSVG(graph, [root.id]) ?? ''
    expect(file.match(/<linearGradient /g)).toHaveLength(2)
    expect(file.match(/ fill="url\(#/g)).toHaveLength(2)
  })

  test('a gradient turned on a stretched layer comes back as it was exported', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const turn = Math.SQRT1_2
    const gradientTransform = { m00: turn, m01: turn, m02: -0.2, m10: -turn, m11: turn, m12: 0.5 }
    const gradientStops = [RED, BLUE].map((color, position) => ({ position, color }))
    const banner = graph.createNode('RECTANGLE', page, {
      width: 200,
      height: 120,
      fills: [{ ...solid(RED), type: 'GRADIENT_LINEAR', gradientStops, gradientTransform }]
    })
    const file = renderNodesToSVG(graph, [banner.id]) ?? ''
    const root = SVGDrawing.read(file)?.addTo(graph, { parentId: page })
    const [back] = graph.getChildren(root?.id ?? '')
    for (const [key, value] of Object.entries(gradientTransform)) {
      expect(back.fills[0].gradientTransform).toHaveProperty(key, expect.closeTo(value, 4))
    }
  })
})

describe('text', () => {
  const texts = (markup: string, size?: string) => new ImportedSVG(markup, size).drawn()

  test('is a layer that grows with it, its top a font size above its baseline', () => {
    const [plain, title] = texts(`
      <text x="10" y="30">Kalka</text>
      <text id="title" x="5" y="90" font-family="Lora" font-size="40" font-weight="700"
        fill="red">Kalka</text>`)
    expect(plain).toMatchObject({ type: 'TEXT', name: 'Kalka', text: 'Kalka', x: 10, y: 18 })
    expect(plain).toMatchObject({ fontFamily: 'Inter', fontSize: 12, fontWeight: 400 })
    expect(plain.textAutoResize).toBe('WIDTH_AND_HEIGHT')
    expect(title).toMatchObject({ name: 'title', text: 'Kalka', x: 5, y: 50 })
    expect(title).toMatchObject({ fontFamily: 'Lora', fontSize: 40, fontWeight: 700 })
    expect(title.fills).toEqual([solid(RED)])
  })

  test('is placed by the edge it is anchored to', () => {
    const [middle, end] = texts(`
      <text x="60" y="30" text-anchor="middle">Middle</text>
      <text x="90" y="60" text-anchor="end">End</text>`)
    expect(middle.textAlignHorizontal).toBe('CENTER')
    expect(middle.x + middle.width / 2).toBeCloseTo(60)
    expect(end.textAlignHorizontal).toBe('RIGHT')
    expect(end.x + end.width).toBeCloseTo(90)
  })

  test('styles a <tspan> as a run of its line, moved along or not', () => {
    const [text] = texts(
      '<text>One <tspan font-weight="700" fill="blue">two</tspan>, <tspan dx="4" font-size="9">three</tspan></text>'
    )
    expect(text.text).toBe('One two, three')
    expect(text.styleRuns).toEqual([
      { start: 4, length: 3, style: { fontWeight: 700, fills: [solid(BLUE)] } },
      { start: 9, length: 5, style: { fontSize: 9 } }
    ])
  })

  test('starts another layer at a <tspan> on another line, in a group with the first', () => {
    const drawing = new ImportedSVG(
      '<text x="10" y="30" font-size="20">Up<tspan x="15" dy="25">Down</tspan></text>'
    )
    expect(drawing.layers()).toMatchObject([{ type: 'GROUP', name: 'Group' }])
    const api = new FigmaAPI(drawing.graph)
    const placed = drawing.drawn().map(({ id, text }) => {
      const layer = api.getNodeById(id)
      return { text, x: layer?.x, y: layer?.y }
    })
    expect(placed).toEqual([
      { text: 'Up', x: 10, y: 10 },
      { text: 'Down', x: 15, y: 35 }
    ])
  })

  test('keeps slant, underline and rotation', () => {
    const drawing = new ImportedSVG(`<text transform="translate(50 100) rotate(-30)"
      style="font-size: 20px; font-style: italic; text-decoration: underline">Slope</text>`)
    const [text] = drawing.drawn()
    expect(text).toMatchObject({ italic: true, textDecoration: 'UNDERLINE' })
    expect(text.fontSize).toBeCloseTo(20)
    // Its top left corner is a font size above the baseline, along the slope.
    const placed = new FigmaAPI(drawing.graph).getNodeById(text.id)
    expect(placed?.rotation).toBeCloseTo(30)
    expect(placed?.x).toBeCloseTo(50 - 20 * Math.sin(Math.PI / 6))
    expect(placed?.y).toBeCloseTo(100 - 20 * Math.cos(Math.PI / 6))
  })

  test('has its white space collapsed, and needs no size around it', () => {
    const drawing = new ImportedSVG('<text x="10" y="30">  much \n   space  </text>', '')
    expect(drawing.root.type).toBe('GROUP')
    expect(drawing.drawn().map(({ text }) => text)).toEqual(['much space'])
  })
})
