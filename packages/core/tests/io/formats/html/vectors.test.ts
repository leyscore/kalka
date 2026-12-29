import { describe, expect, test } from 'bun:test'

import { BLUE, fade, GREEN, INK, line, RED, solid } from '#core-tests/helpers/canvas/stage'

import type { DesignNode } from '@kalka/dom-css/export'
import { SceneGraph, type NodeType, type SceneNode, type Vector } from '@kalka/scene-graph'

import { placeIcon } from '#core/icons/render'
import { buildIconData } from '#core/icons/svg'
import { renderNodesToHTML } from '#core/io/formats/html'
import { createVectorElement, vectorElement } from '#core/io/formats/html/vectors'

/** Layers in a frame of their own, exported to HTML. */
class Card {
  readonly graph = new SceneGraph()
  readonly frame = this.graph.createNode('FRAME', this.graph.getPages()[0].id, {
    width: 200,
    height: 100
  })

  add(type: NodeType, props: Partial<SceneNode>, id?: string): SceneNode {
    if (id) return this.graph.createNodeWithId(id, type, this.frame.id, props)
    return this.graph.createNode(type, this.frame.id, props)
  }

  icon(body: string): SceneNode {
    const data = buildIconData({ body, width: 24, height: 24 }, { prefix: 'kit', name: 'leaf' }, 24)
    return placeIcon(this.graph, this.frame.id, data, { size: 24, color: GREEN })
  }

  async html(): Promise<string> {
    return (await renderNodesToHTML(this.graph, [this.frame.id])).html
  }

  async drawings(): Promise<string[]> {
    return (await this.html()).match(/<svg.*?<\/svg>/gs) ?? []
  }
}

const SIDE = { width: 80, height: 80 }

/** A path through points, each joined to the next and, when `closed`, the last to the first. */
function straightPath(points: Vector[], closed = false): SceneNode['vectorNetwork'] {
  const still = { x: 0, y: 0 }
  const joins = closed ? points.length : points.length - 1
  return {
    vertices: points,
    segments: Array.from({ length: joins }, (_, start) => ({
      start,
      end: (start + 1) % points.length,
      tangentStart: still,
      tangentEnd: still
    })),
    regions: closed ? [{ windingRule: 'NONZERO', loops: [points.map((_, index) => index)] }] : []
  }
}

describe('shapes in an HTML export', () => {
  test('are an SVG each, let past its box, in the paint of the layer', async () => {
    const card = new Card()
    card.add('STAR', { ...SIDE, fills: [solid(RED)] })
    card.add('STAR', { ...SIDE, fills: [solid(INK, { opacity: 0.1 })] })
    const drawings = await card.drawings()
    expect(drawings).toHaveLength(2)
    for (const drawing of drawings) {
      expect(drawing).toMatch(/^<svg [^>]*class="icon"/)
      expect(drawing.match(/<polygon points=/g)).toHaveLength(1)
    }
    expect(await card.html()).toMatch(/\.icon ?\{[^}]*overflow: visible/)
    expect(drawings[0]).toContain('fill="#FF0000"')
    expect(drawings[1]).toContain('fill="#0000001A"')
  })

  // A page has one set of ids for all its drawings.
  test.each([
    ['of any id', undefined, undefined],
    ['whose ids differ by punctuation', 'a:b', 'a-b']
  ])('of layers %s keep their gradients to themselves', async (_, one, other) => {
    const card = new Card()
    for (const id of [one, other]) card.add('STAR', { ...SIDE, fills: [fade(RED, BLUE)] }, id)
    const gradients = (await card.drawings()).map((drawing) => {
      const gradient = /<linearGradient[^>]* id="([^"]+)"/.exec(drawing)?.[1]
      expect(drawing).toContain(`fill="url(#${gradient})"`)
      return gradient
    })
    expect(gradients).toHaveLength(2)
    expect(gradients[0]).not.toBe(gradients[1])
  })

  test('as flat as a line are a pixel high, for a browser to draw them', async () => {
    const card = new Card()
    const ends = [
      { x: 0, y: 0 },
      { x: 120, y: 0 }
    ]
    const props = { width: 120, height: 0, strokes: [line(INK, 2)] }
    card.add('VECTOR', { ...props, vectorNetwork: straightPath(ends) })
    const [drawing] = await card.drawings()
    expect(drawing).toStartWith('<svg width="120" height="1" viewBox="0 0 120 1"')
  })
})

describe('a closed vector in an HTML export', () => {
  const corners = [
    { x: 0, y: 0 },
    { x: 80, y: 0 },
    { x: 80, y: 80 },
    { x: 0, y: 80 }
  ]

  test.each([
    ['INSIDE', 'clipPath', 'clip-path'],
    ['OUTSIDE', 'mask', 'mask']
  ] as const)('is stroked %s its edge through a %s', async (align, tag, attribute) => {
    const card = new Card()
    const strokes = [line(INK, 6, { align })]
    card.add('VECTOR', { ...SIDE, vectorNetwork: straightPath(corners, true), strokes })
    const [drawing] = await card.drawings()
    const id = new RegExp(`<${tag}[^>]* id="([^"]+)"`).exec(drawing)?.[1]
    expect(id).toBeDefined()
    expect(drawing).toContain(`${attribute}="url(#${id})"`)
    expect(drawing.match(/stroke-width="[^"]+"/g)).toEqual(['stroke-width="12"'])
  })
})

describe('icons in an HTML export', () => {
  const LEAF = '<path fill="currentColor" d="M0 0h12v12H0z"/>'
  const RED_VEIN = '<path fill="#ff0000" d="M12 12h12v12H12z"/>'

  test('are one SVG with their name, whose color CSS can change', async () => {
    const card = new Card()
    card.icon(LEAF + RED_VEIN)
    const [drawing, ...others] = await card.drawings()
    expect(others).toBeEmpty()
    const opening = drawing.slice(0, drawing.indexOf('>'))
    expect(opening).toContain('data-icon="kit:leaf"')
    expect(opening).toMatch(/style="[^"]*color: #00FF00/)
    // Only what is drawn in the icon's color follows it.
    expect(drawing.match(/ fill="[^"]+"/g)).toEqual([' fill="currentColor"', ' fill="#FF0000"'])
  })

  test('lose their name, not their color, once something is drawn over them', async () => {
    const card = new Card()
    const icon = card.icon(LEAF)
    card.graph.createNode('RECTANGLE', icon.id, { width: 4, height: 4, fills: [solid(BLUE)] })
    const [drawing, ...others] = await card.drawings()
    expect(others).toBeEmpty()
    expect(drawing).not.toContain('data-icon')
    expect(drawing).toContain('fill="currentColor"')
    expect(drawing).toContain('fill="#0000FF"')
  })
})

describe('boolean operations in an HTML export', () => {
  function union() {
    const card = new Card()
    const layer = card.add('BOOLEAN_OPERATION', {
      width: 150,
      height: 100,
      booleanOperation: 'UNION',
      fills: [solid(BLUE)]
    })
    for (const type of ['RECTANGLE', 'ELLIPSE'] as const) {
      card.graph.createNode(type, layer.id, { width: 100, height: 100, fills: [solid(RED)] })
    }
    return { graph: card.graph, layer }
  }

  /** What a drawing holds, as each element's tag and attributes. */
  function shapes(drawing: DesignNode | null) {
    if (drawing?.type !== 'element') throw new Error('Nothing was drawn')
    expect(drawing.tagName).toBe('svg')
    return drawing.children.map((child) =>
      child.type === 'element' ? { tag: child.tagName, ...child.attrs } : child
    )
  }

  test('are the outline that was computed, without the shapes they are made of', () => {
    const { graph, layer } = union()
    const d = 'M0 0L150 0L150 100L0 100Z'
    const draw = createVectorElement({ booleanPath: () => ({ d, evenOdd: true }) })
    expect(shapes(draw(graph, layer))).toMatchObject([
      { tag: 'path', d, fill: '#0000FF', 'fill-rule': 'evenodd' }
    ])
  })

  test('are the outline their file has when none can be computed', () => {
    const { graph, layer } = union()
    // A command byte then two 32-bit floats for each point, and a byte to close.
    const corners = [
      [1, 0, 0],
      [2, 150, 0],
      [2, 0, 100]
    ]
    const commandsBlob = Buffer.concat([
      ...corners.flatMap(([command, ...point]) => [
        Buffer.of(command),
        Buffer.from(Float32Array.from(point).buffer)
      ]),
      Buffer.of(0)
    ])
    graph.updateNode(layer.id, { fillGeometry: [{ windingRule: 'NONZERO', commandsBlob }] })
    const saved = graph.getNode(layer.id) ?? layer
    const drawing = createVectorElement({ booleanPath: () => null })(graph, saved)
    expect(shapes(drawing)).toMatchObject([
      { tag: 'path', d: 'M0 0L150 0L0 100Z', fill: '#0000FF' }
    ])
    expect(vectorElement(graph, saved)).toEqual(drawing)
  })
})
