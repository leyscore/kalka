import { describe, expect, test } from 'bun:test'

import { draw, frame, line, rectangle, size, solid } from '#dom-css-tests/drawing'

import { sceneNodeToDesignDocument } from '@kalka/dom-css/export'
import { SceneGraph, type Fill, type SceneNode } from '@kalka/scene-graph'

/** A GIF header of 20 × 10 pixels, which is all the projection reads. */
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 20, 0, 10, 0, 0, 0])
const RED = solid(1, 0, 0)

const picture = (fields: Partial<Fill> = {}): Fill => {
  const paint = { ...solid(0, 0, 0), type: 'IMAGE', imageHash: 'gif', imageScaleMode: 'FILL' }
  return { ...paint, ...fields } as Fill
}

/** The element of a frame painted with `fills`, holding a layer when asked. */
function project(fills: Fill[], fields: Partial<SceneNode> = {}, holdsLayer = false) {
  const graph = new SceneGraph()
  graph.images.set('gif', GIF)
  const held = holdsLayer ? [rectangle('Held', size(10, 10))] : []
  const card = frame('Card', { ...size(200, 100), fills, ...fields }, ...held)
  const layer = draw(graph, graph.getPages()[0].id, card)
  const [drawn] = sceneNodeToDesignDocument(graph, layer.id).children
  if (drawn.type === 'text') throw new Error('A frame is drawn as text')
  return { tagName: drawn.tagName, attrs: drawn.attrs, style: drawn.inlineStyle ?? {} }
}

/** The SVG file a background layer embeds, as text. */
function drawing(image: string): string {
  return decodeURIComponent(/^url\("data:image\/svg\+xml,([^"]*)"\)$/.exec(image)?.[1] ?? '')
}

describe('a picture among other fills', () => {
  test('lies over the color under it, blended with it', () => {
    const { tagName, style } = project([
      RED,
      picture({ imageScaleMode: 'FIT', blendMode: 'LUMINOSITY' })
    ])
    expect(tagName).toBe('div')
    expect(style['background-color']).toBe('#FF0000')
    expect(style['background-image']).toStartWith('url("data:image/png;base64,')
    expect(style['background-size']).toBe('contain')
    expect(style['background-position']).toBe('center')
    expect(style['background-repeat']).toBe('no-repeat')
    expect(style['background-blend-mode']).toBe('luminosity')
  })

  test('lies under a color over it, in the element that names the picture', () => {
    const { tagName, attrs, style } = project([picture(), { ...RED, opacity: 0.5 }])
    expect(tagName).toBe('img')
    expect(attrs.src).toStartWith('data:image/png;base64,')
    expect(style['background-image']).toMatch(/^linear-gradient\(.*\), url\(/)
    expect(style['background-size']).toBe('auto, cover')
    // The element's own picture would cover the color.
    expect(style['object-position']).toBe('-100000px 0')
  })

  test('fades and is adjusted alone', () => {
    const { style } = project([
      RED,
      picture({ imageScaleMode: 'FIT', opacity: 0.5, filters: { saturation: -1 } })
    ])
    const svg = drawing(style['background-image'])
    expect(svg).toContain('opacity="0.5"')
    expect(svg).toContain('feColorMatrix')
    expect(svg).toContain('preserveAspectRatio="xMidYMid meet"')
    expect(svg).toContain('href="data:image/png;base64,')
    expect(style['background-size']).toBe('100% 100%')
    expect(style.opacity).toBeUndefined()
    expect(style.filter).toBeUndefined()
  })

  test('that the document does not hold leaves the color', () => {
    const { style } = project([RED, picture({ imageHash: 'missing' })])
    expect(style['background-color']).toBe('#FF0000')
    expect(style['background-image']).toBeUndefined()
  })
})

describe('a picture behind layers', () => {
  test('is the background of their frame, which is no image element', () => {
    const { tagName, attrs, style } = project([picture()], {}, true)
    expect(tagName).toBe('div')
    expect(attrs.src).toBeUndefined()
    expect(style['background-image']).toStartWith('url("data:image/png;base64,')
    expect(style['background-size']).toBe('cover')
  })

  test('keeps its tile and its crop', () => {
    const tiled = project([picture({ imageScaleMode: 'TILE', scale: 0.5 })], {}, true).style
    expect(tiled['background-size']).toBe('10px 5px')
    expect(tiled['background-repeat']).toBe('repeat')
    const imageTransform = { m00: 0.25, m01: 0, m02: 0.4, m10: 0, m11: 1, m12: 0 }
    const cropped = project([picture({ imageScaleMode: 'CROP', imageTransform })], {}, true).style
    expect(cropped['background-size']).toBe('800px 100px')
    expect(cropped['background-position']).toBe('-320px 0px')
  })
})

describe('a picture alone', () => {
  test('stays an image element, faded with its paint', () => {
    const { tagName, style } = project([picture({ opacity: 0.5 })], { opacity: 0.5 })
    expect(tagName).toBe('img')
    expect(style['object-fit']).toBe('cover')
    expect(style.opacity).toBe('0.25')
    expect(style['background-image']).toBeUndefined()
  })

  test('fades by itself where a border keeps its strength', () => {
    const { style } = project([picture({ opacity: 0.5 })], { strokes: [line(2, RED)] })
    expect(style.opacity).toBeUndefined()
    expect(drawing(style['background-image'])).toContain('opacity="0.5"')
  })

  test('that is hidden is not drawn', () => {
    const { tagName, attrs } = project([picture({ visible: false })])
    expect(tagName).toBe('div')
    expect(attrs.src).toBeUndefined()
  })

  test('that is hidden leaves the color over it', () => {
    const { style } = project([picture({ visible: false }), RED])
    expect(style['background-color']).toBe('#FF0000')
  })
})
