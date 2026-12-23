import { describe, expect, test } from 'bun:test'

import { paintOf, pictureOf } from '#core-tests/helpers/sketch'

import { SceneGraph, type Fill, type SceneNode } from '@kalka/scene-graph'

import { renderNodesToSVG } from '#core/io/formats/svg/export'

function pattern(sourceNodeId: string, fields: Partial<Fill> = {}): Fill {
  return {
    type: 'PATTERN',
    sourceNodeId,
    color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true,
    ...fields
  }
}

function patterned(fill: (sourceId: string) => Fill) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const dot = graph.createNode('ELLIPSE', page, {
    x: -500,
    width: 20,
    height: 10,
    visible: false,
    fills: [paintOf({ r: 1, g: 0, b: 0, a: 1 })]
  })
  const filled = graph.createNode('VECTOR', page, { width: 200, height: 100 })
  graph.updateNode(filled.id, { fills: [fill(dot.id)] })
  return { svg: renderNodesToSVG(graph, [filled.id]) ?? '', dot, filled, graph, page }
}

describe('SVG export of pattern fills', () => {
  test('fills with a pattern repeating the hidden source at its scale', () => {
    const { svg } = patterned((id) => pattern(id, { scale: 2 }))
    expect(svg).toContain('<pattern id="pat0" patternUnits="userSpaceOnUse" width="40" height="20"')
    expect(svg).toContain('translate(0 0) scale(2)')
    expect(svg).toContain('<ellipse')
    expect(svg).toContain('fill="url(#pat0)"')
  })

  test('wraps hexagonal copies across the tile edge', () => {
    const { svg } = patterned((id) => pattern(id, { patternTileType: 'HORIZONTAL_HEXAGONAL' }))
    expect(svg.match(/<ellipse/g)).toHaveLength(5)
  })

  test('draws nothing for a pattern that repeats its own layer', () => {
    const { graph, filled } = patterned((id) => pattern(id))
    graph.updateNode(filled.id, { fills: [pattern(filled.id)] })
    expect(renderNodesToSVG(graph, [filled.id]) ?? '').not.toContain('<pattern')
  })
})

describe('SVG export of tiled images', () => {
  test('repeats the image at its size times its scale', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    graph.images.set('gif', new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 20, 0, 10, 0]))
    const filled = graph.createNode('RECTANGLE', page, {
      width: 200,
      height: 100,
      fills: [pictureOf('gif', { imageScaleMode: 'TILE', scale: 2 })]
    })
    const svg = renderNodesToSVG(graph, [filled.id]) ?? ''
    expect(svg).toContain('patternUnits="userSpaceOnUse" width="40" height="20"')
  })
})

describe('SVG export of images', () => {
  const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 20, 0, 10, 0])

  function pictured(fields: Partial<Fill>, layer: Partial<SceneNode> = {}): string {
    const graph = new SceneGraph()
    graph.images.set('gif', GIF)
    const filled = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
      width: 200,
      height: 100,
      fills: [pictureOf('gif', fields)],
      ...layer
    })
    return renderNodesToSVG(graph, [filled.id]) ?? ''
  }

  test('keeps the opacity of an image, whole or tiled', () => {
    expect(pictured({ opacity: 0.4 })).toMatch(/<image [^>]*opacity="0.4"/)
    expect(pictured({ opacity: 0.4, imageScaleMode: 'TILE' })).toMatch(/<image [^>]*opacity="0.4"/)
  })

  test('counts the opacity of an image that paints a stroke once', () => {
    const stroke = { ...pictureOf('gif', { opacity: 0.4 }), weight: 4, align: 'CENTER' as const }
    const svg = pictured({}, { fills: [], strokes: [stroke] })
    expect(svg).toContain('stroke-opacity="0.4"')
    expect(svg).not.toMatch(/<image [^>]*opacity/)
  })

  test('shows the part of the image a crop keeps over the whole layer', () => {
    // The right half and the bottom quarter of the image.
    const imageTransform = { m00: 0.5, m01: 0, m02: 0.5, m10: 0, m11: 0.25, m12: 0.75 }
    const svg = pictured({ imageScaleMode: 'CROP', imageTransform })
    expect(svg).toContain('preserveAspectRatio="none"')
    expect(svg).toContain('transform="matrix(2 0 0 4 -200 -300)"')
  })

  test('blends an image with what is under it, and not its stroke', () => {
    const stroke = { ...paintOf({ r: 1, g: 0, b: 0, a: 1 }), weight: 4, align: 'CENTER' as const }
    const [image, outline] =
      pictured({ blendMode: 'MULTIPLY' }, { strokes: [stroke] }).match(
        /<rect width="200"[^>]*>/g
      ) ?? []
    expect(image).toContain('style="mix-blend-mode: multiply"')
    expect(image).not.toContain('stroke')
    expect(outline).toContain('fill="none"')
    expect(outline).toContain('stroke="#FF0000"')
    expect(outline).not.toContain('mix-blend-mode')
  })
})
