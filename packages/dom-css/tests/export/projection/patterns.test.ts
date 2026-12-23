import { describe, expect, test } from 'bun:test'

import {
  sceneNodeToDesignDocument,
  type DesignElement,
  type DesignNode,
  type VectorElementRenderer
} from '@kalka/dom-css/export'
import { SceneGraph, type Fill } from '@kalka/scene-graph'

function element(node: DesignNode | undefined): DesignElement {
  if (node?.type !== 'element') throw new Error('Expected an element')
  return node
}

/** A stand-in for the SVG export: each layer as a circle filling its box, named by layer. */
const vectorElement: VectorElementRenderer = (_graph, node) => ({
  type: 'element',
  tagName: 'svg',
  attrs: { width: String(node.width), height: String(node.height), 'data-layer': node.name },
  children: [{ type: 'element', tagName: 'circle', attrs: { r: '1' }, children: [] }]
})

function tileImages(value: string | undefined): string[] {
  return [...(value ?? '').matchAll(/url\("data:image\/svg\+xml,([^"]*)"\)/g)].map((match) =>
    decodeURIComponent(match[1])
  )
}

function patterned(fills: (sourceId: string) => Fill[]) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const dot = graph.createNode('ELLIPSE', page.id, {
    name: 'Dot',
    width: 20,
    height: 10,
    visible: false
  })
  const filled = graph.createNode('RECTANGLE', page.id, {
    name: 'Filled',
    width: 200,
    height: 100,
    fills: fills(dot.id)
  })
  return { graph, filled }
}

function project(graph: SceneGraph, id: string) {
  return (
    element(sceneNodeToDesignDocument(graph, id, { vectorElement }).children[0]).inlineStyle ?? {}
  )
}

const pattern = (sourceNodeId: string, fields: Partial<Fill> = {}): Fill => ({
  type: 'PATTERN',
  sourceNodeId,
  color: { r: 1, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  ...fields
})

describe('pattern fill projection', () => {
  test('repeats a tile drawing the hidden source from the layer corner', () => {
    const { graph, filled } = patterned((id) => [pattern(id, { scale: 2 })])
    const style = project(graph, filled.id)
    expect(style['background-size']).toBe('40px 20px')
    expect(style['background-repeat']).toBe('repeat')
    expect(style['background-origin']).toBe('border-box')
    const [tile] = tileImages(style['background-image'])
    expect(tile).toContain('data-layer="Dot"')
    expect(tile).toContain('translate(0 0) scale(2)')
  })

  test('wraps a hexagonal copy that crosses the tile edge', () => {
    const { graph, filled } = patterned((id) => [
      pattern(id, { patternTileType: 'HORIZONTAL_HEXAGONAL' })
    ])
    const [tile] = tileImages(project(graph, filled.id)['background-image'])
    expect(tile.match(/data-layer="Dot"/g)).toHaveLength(5)
    expect(tile).toContain('translate(-10 -5)')
  })

  test('lies over the solid color under it', () => {
    const { graph, filled } = patterned((id) => [
      { type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1, visible: true },
      pattern(id)
    ])
    const style = project(graph, filled.id)
    expect(style['background-image']).toStartWith('url(')
    expect(style['background-size']).toBe('20px 10px')
    expect(style['background-color']).toBe('#0000FF')
  })

  test('leaves a pattern without a source to the table', () => {
    const { graph, filled } = patterned(() => [pattern('missing')])
    expect(project(graph, filled.id)['background-image']).toBeUndefined()
  })
})

/** A GIF header of 20 × 10 pixels, which is all the projection reads. */
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 20, 0, 10, 0, 0, 0])

function tiled(fields: Partial<Fill>) {
  const graph = new SceneGraph()
  graph.images.set('gif', GIF)
  const page = graph.getPages()[0]
  const filled = graph.createNode('RECTANGLE', page.id, {
    width: 200,
    height: 100,
    fills: [
      {
        type: 'IMAGE',
        imageHash: 'gif',
        imageScaleMode: 'TILE',
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        ...fields
      }
    ]
  })
  return { graph, filled }
}

describe('tiled image projection', () => {
  test('repeats the image at its size times its scale, ignoring the image transform', () => {
    const { graph, filled } = tiled({
      scale: 0.5,
      imageTransform: { m00: 3, m01: 0, m02: 0, m10: 0, m11: 3, m12: 0 }
    })
    const projected = element(sceneNodeToDesignDocument(graph, filled.id).children[0])
    const style = projected.inlineStyle ?? {}
    expect(projected.tagName).toBe('img')
    expect(style['background-image']).toStartWith('url("data:image/png;base64,')
    expect(style['background-size']).toBe('10px 5px')
    expect(style['background-repeat']).toBe('repeat')
  })

  test('is left to the saved fills where the format asks', () => {
    const { graph, filled } = tiled({})
    const projected = element(
      sceneNodeToDesignDocument(graph, filled.id, { tiles: false }).children[0]
    )
    expect(projected.inlineStyle?.['background-image']).toBeUndefined()
  })
})

describe('cropped image projection', () => {
  test('shows the part of the image the transform selects, scaled to the layer', () => {
    // The layer shows a quarter of the image's width from 40% across, and its full height.
    const { graph, filled } = tiled({
      imageScaleMode: 'CROP',
      imageTransform: { m00: 0.25, m01: 0, m02: 0.4, m10: 0, m11: 1, m12: 0 }
    })
    const projected = element(sceneNodeToDesignDocument(graph, filled.id).children[0])
    const style = projected.inlineStyle ?? {}
    expect(projected.tagName).toBe('img')
    expect(style['background-size']).toBe('800px 100px')
    expect(style['background-position']).toBe('-320px 0px')
    expect(style['background-repeat']).toBe('no-repeat')
  })

  test('turns and flips the image with its crop, in a file as large as the layer', () => {
    const drawn = (imageTransform: Fill['imageTransform']) => {
      const { graph, filled } = tiled({ imageScaleMode: 'CROP', imageTransform })
      const projected = element(sceneNodeToDesignDocument(graph, filled.id).children[0])
      expect(projected.inlineStyle?.['background-size']).toBe('100% 100%')
      return decodeURIComponent(projected.inlineStyle?.['background-image'] ?? '')
    }
    const turned = drawn({ m00: 0, m01: 1, m02: 0, m10: -1, m11: 0, m12: 1 })
    expect(turned).toContain('viewBox="0 0 200 100"')
    expect(turned).toContain('transform="matrix(0 0.5 -2 0 200 0)"')
    const flipped = drawn({ m00: -1, m01: 0, m02: 1, m10: 0, m11: 1, m12: 0 })
    expect(flipped).toMatch(/transform="matrix\(-1 0 -?0 1 200 0\)"/)
  })
})
