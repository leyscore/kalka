import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { BLUE, effect, INK, line, RED, solid } from '#core-tests/helpers/canvas/stage'

import { TransformMatrix, type Mat3, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { BUILTIN_IO_FORMATS } from '#core/io'
import { hasUnsupportedTransform, nodeBox } from '#core/io/formats/pptx/geometry'

import { exportDeck, inches, openDeck, slideFrame, WIDE } from './deck'

const FADE = solid(INK, {
  type: 'GRADIENT_LINEAR',
  gradientStops: [
    { position: 0, color: RED },
    { position: 1, color: BLUE }
  ]
})
const HALF = '<a:alpha val="50000"/>'

/** Adds a red square, which PowerPoint draws itself unless `props` ask for more. */
function square(graph: SceneGraph, parent: SceneNode, props: Partial<SceneNode> = {}) {
  return graph.createNode('RECTANGLE', parent.id, {
    x: 100,
    y: 100,
    width: 100,
    height: 100,
    fills: [solid(RED)],
    ...props
  })
}

async function deckOf(graph: SceneGraph, ...layers: SceneNode[]) {
  return expectDefined(await exportDeck(graph, ...layers), 'a file')
}

describe('slides', () => {
  test('there is one for each visible frame, and no file without any', async () => {
    const { graph, page, root } = slideFrame()
    const second = graph.createNode('FRAME', page, { width: 1280, height: 720 })
    const hidden = graph.createNode('FRAME', page, { width: 9, height: 9, visible: false })

    expect((await deckOf(graph, root, hidden, second)).slides).toHaveLength(2)
    expect(await exportDeck(graph, hidden)).toBeNull()
    expect(await exportDeck(graph)).toBeNull()
  })

  test('a document gives the frames of all its pages', async () => {
    const { graph } = slideFrame()
    graph.createNode('FRAME', graph.addPage('Annex').id, { width: 1280, height: 720 })
    const format = BUILTIN_IO_FORMATS.find(({ id }) => id === 'pptx')
    const write = expectDefined(format?.exportContent, 'the PowerPoint export')

    const { data } = await write({ graph, target: { scope: 'document' } }, {})

    if (!(data instanceof Uint8Array)) throw new Error('Expected bytes')
    expect(openDeck(data).slides).toHaveLength(2)
  })

  test('a frame of another shape than the first is fitted in the middle', async () => {
    const { graph, page, root } = slideFrame()
    const tall = graph.createNode('FRAME', page, { width: 1000, height: 1000, fills: [solid(RED)] })

    const [, [shape]] = (await deckOf(graph, root, tall)).elements

    for (const side of shape.size) expect(side).toBeCloseTo(7.5, 2)
    expect(shape.middle[0]).toBeCloseTo(WIDE / 2, 2)
    expect(shape.middle[1]).toBeCloseTo(7.5 / 2, 2)
  })
})

describe('the background of a slide', () => {
  test('is the color of its frame, however see-through', async () => {
    const { graph, root } = slideFrame({ fills: [solid({ r: 0.2, g: 0.4, b: 0.6, a: 0.5 })] })

    const { slides, elements } = await deckOf(graph, root)

    expect(slides[0]).toMatch(/<p:bg>.*336699.*<\/p:bg>/s)
    expect(slides[0]).toContain(HALF)
    expect(elements[0]).toEqual([])
  })

  test('is a shape when the frame has a border', async () => {
    const { graph, root } = slideFrame({ strokes: [line(INK, 4)] })

    const { elements, pictures, stats } = await deckOf(graph, root)

    expect(elements[0]).toHaveLength(1)
    expect(elements[0][0].size[0]).toBeCloseTo(WIDE, 2)
    expect([pictures, stats.fallback]).toEqual([0, 0])
  })

  test('is a picture of the frame alone when it is a gradient', async () => {
    const { graph, root } = slideFrame({ fills: [FADE] })
    graph.createNode('TEXT', root.id, { text: 'Agenda', width: 400, height: 60 })

    const { slides, drawn } = await deckOf(graph, root)

    expect(drawn).toEqual([{ ids: [root.id], paintOnly: true }])
    expect(slides[0]).toContain('Agenda')
  })
})

describe('elements people can edit', () => {
  test('text keeps its font, its color, and the words set apart', async () => {
    const { graph, root } = slideFrame()
    graph.createNode('TEXT', root.id, {
      text: 'Sales are up',
      width: 400,
      height: 60,
      fontFamily: 'Inter',
      fills: [solid(RED)],
      styleRuns: [{ start: 0, length: 5, style: { fontWeight: 700 } }]
    })

    const [xml] = (await deckOf(graph, root)).slides
    const runs = xml.match(/<a:r>.*?<\/a:r>/gs) ?? []

    expect(runs.map((run) => /<a:t>(.*)<\/a:t>/.exec(run)?.[1])).toEqual(['Sales', ' are up'])
    expect(runs.map((run) => run.includes('b="1"'))).toEqual([true, false])
    for (const run of runs) {
      expect(run).toContain('FF0000')
      expect(run).toContain('Inter')
    }
  })

  test('a line keeps how see-through its color is', async () => {
    const { graph, root } = slideFrame()
    const strokes = [line({ ...RED, a: 0.5 }, 2)]
    graph.createNode('LINE', root.id, { width: 200, height: 2, strokes })

    const [xml] = (await deckOf(graph, root)).slides

    expect(xml).toContain('FF0000')
    expect(xml).toContain(HALF)
  })

  test('a box turned by the frame around it stays centered in that frame', async () => {
    const { graph, root } = slideFrame()
    const turned = graph.createNode('FRAME', root.id, {
      x: 400,
      y: 200,
      width: 200,
      height: 100,
      rotation: 90
    })
    square(graph, turned, { x: 0, y: 0, width: 200, height: 100 })

    const [elements] = (await deckOf(graph, root)).elements

    expect(elements).toHaveLength(1)
    const [{ turn, middle, size }] = elements
    expect(turn).toBeCloseTo(90, 3)
    expect(middle[0]).toBeCloseTo(inches(500), 3)
    expect(middle[1]).toBeCloseTo(inches(250), 3)
    expect(size[0]).toBeCloseTo(inches(200), 3)
    expect(size[1]).toBeCloseTo(inches(100), 3)
  })

  test('a hard shadow is a shape behind, moved the way the layer is turned', async () => {
    const { graph, root } = slideFrame()
    const effects = [effect('DROP_SHADOW', { offset: { x: 10, y: 0 } })]
    square(graph, root, { height: 50, rotation: 90, effects })

    const [[shadow, shape]] = (await deckOf(graph, root)).elements

    expect(shadow.middle[0]).toBeCloseTo(shape.middle[0], 3)
    expect(shadow.middle[1] - shape.middle[1]).toBeCloseTo(inches(10), 3)
  })

  test('a hidden mask and a frame that clips nothing off are no reason for a picture', async () => {
    const { graph, root } = slideFrame()
    const size = { width: 300, height: 300 }
    const clip = graph.createNode('FRAME', root.id, { ...size, clipsContent: true })
    square(graph, clip)
    square(graph, root, { isMask: true, visible: false })

    const { slides, drawn, stats } = await deckOf(graph, root)

    expect(slides[0]).toContain('FF0000')
    expect(drawn).toEqual([])
    expect(stats.fallback).toBe(0)
  })
})

describe('what PowerPoint cannot draw is a picture', () => {
  const shade = (x: number, spread = 0) =>
    effect('DROP_SHADOW', { offset: { x, y: 8 }, radius: 8, spread })

  test.each<[reason: string, props: Partial<SceneNode>]>([
    ['gradient fill', { fills: [FADE] }],
    ['asymmetric corners', { independentCorners: true, topLeftRadius: 20 }],
    ['multiple shadows', { effects: [shade(8), shade(-8)] }],
    ['shadow spread', { effects: [shade(8, 4)] }],
    ['multiple strokes', { strokes: [line(RED, 2), line(BLUE, 2)] }]
  ])('a layer with %s', async (reason, props) => {
    const { graph, root } = slideFrame()
    const odd = square(graph, root, props)
    square(graph, root, { x: 300, fills: [solid(BLUE)] })

    const { slides, drawn, pictures, stats } = await deckOf(graph, root)

    expect(drawn).toEqual([{ ids: [odd.id] }])
    expect(pictures).toBe(1)
    expect(slides[0]).toContain('0000FF')
    expect(stats).toMatchObject({ editable: 1, fallback: 1, fallbackReasons: { [reason]: 1 } })
  })

  test('an icon, in one piece rather than a picture per path', async () => {
    const { graph, root } = slideFrame()
    const icon = graph.createNode('FRAME', root.id, { width: 48, height: 48, fills: [] })
    for (const name of ['roof', 'walls', 'door']) {
      graph.createNode('VECTOR', icon.id, { name, width: 48, height: 48, fills: [solid(RED)] })
    }

    const { drawn, pictures, stats } = await deckOf(graph, root)

    expect(drawn).toEqual([{ ids: [icon.id] }])
    expect(pictures).toBe(1)
    expect(stats.fallbackReasons).toEqual({ 'vector graphics': 1 })
  })

  test.each([
    ['a frame', false],
    ['a whole slide', true]
  ])('%s that cuts a layer off, so that none of the layer shows past it', async (_, isSlide) => {
    const { graph, root } = slideFrame({ clipsContent: isSlide })
    const cutter = isSlide
      ? root
      : graph.createNode('FRAME', root.id, { width: 200, height: 200, clipsContent: true })
    square(graph, cutter, { x: cutter.width - 50 })

    const { slides, drawn, stats } = await deckOf(graph, root)

    expect(drawn).toEqual([{ ids: [cutter.id] }])
    expect(slides[0]).not.toContain('FF0000')
    expect(stats.fallbackReasons).toEqual({ 'clipped content': 1 })
  })

  test('a whole slide with a mask', async () => {
    const { graph, root } = slideFrame()
    square(graph, root, { isMask: true })
    square(graph, root, { x: 150 })

    const { slides, drawn, stats } = await deckOf(graph, root)

    expect(drawn).toEqual([{ ids: [root.id] }])
    expect(slides[0]).not.toContain('FF0000')
    expect(stats.fallbackReasons).toEqual({ 'contains mask': 1 })
  })
})

test('a layer is measured as its slide scales it, unless it is skewed', () => {
  const { graph, root } = slideFrame()
  const layer = square(graph, root, { x: 0, y: 0, height: 50 })
  const slide = {
    graph,
    pxPerInch: 100,
    offsetX: 0,
    offsetY: 0,
    toSlideSpace: TransformMatrix.scaled(2, 3)
  }

  const { w, h } = nodeBox(slide, layer)
  expect([w, h]).toEqual([2, 1.5])
  expect(hasUnsupportedTransform(slide, layer)).toBeFalse()
  const leaning: Mat3 = [1, 0.3, 0, 0, 1, 0, 0, 0, 1]
  expect(hasUnsupportedTransform({ ...slide, toSlideSpace: leaning }, layer)).toBeTrue()
})
