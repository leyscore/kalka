import { describe, expect, test } from 'bun:test'

import { BLUE, effect, GREEN, INK, line, RED, solid } from '#core-tests/helpers/canvas/stage'
import { drawn, SVGPage } from '#core-tests/helpers/svg'

import type { Fill, SceneNode } from '@kalka/scene-graph'

const BOX = { width: 100, height: 50 }
const RED_BOX: Partial<SceneNode> = { ...BOX, fills: [solid(RED)] }
const RED_RECT = '<rect width="100" height="50" fill="#FF0000"/>'

describe('an SVG file', () => {
  test('is cropped to the layers it draws', () => {
    const page = new SVGPage()
    const left = page.add('RECTANGLE', { x: 30, y: 10, width: 50, height: 50, fills: [solid(RED)] })
    const right = page.add('ELLIPSE', { x: 90, y: 10, width: 40, height: 40, fills: [solid(BLUE)] })
    const [root, ...drawing] = page.lines(left, right)
    expect(root).toMatch(/^<svg xmlns="[^"]+svg".* width="100" height="50" viewBox="0 0 100 50">$/)
    expect(drawing).toEqual([
      '<rect width="50" height="50" fill="#FF0000"/>',
      '<g transform="translate(60, 0)">',
      '<ellipse cx="20" cy="20" rx="20" ry="20" fill="#0000FF"/>',
      '</g>',
      '</svg>'
    ])
  })

  test('opens with an XML declaration unless told not to', () => {
    const page = new SVGPage()
    const layers = [page.add('RECTANGLE', RED_BOX)]
    const bare = page.export(layers, { xmlDeclaration: false })
    expect(bare).toStartWith('<svg ')
    expect(page.export(layers)).toBe(`<?xml version="1.0" encoding="UTF-8"?>\n${bare}`)
  })

  test('is not made for layers that draw nothing', () => {
    const page = new SVGPage()
    expect(page.export([])).toBeNull()
    expect(page.export([page.add('RECTANGLE', { ...RED_BOX, visible: false })])).toBeNull()
    expect(page.export([page.add('GROUP', BOX)])).toBeNull()
  })
})

describe('shapes', () => {
  test('an ellipse is written by its centre and radii', () => {
    expect(drawn('ELLIPSE', { width: 80, height: 60, fills: [solid(GREEN)] })).toEqual([
      '<ellipse cx="40" cy="30" rx="40" ry="30" fill="#00FF00"/>'
    ])
  })

  test('smoothed corners ease into their edges, one radius or four', () => {
    const box = { ...RED_BOX, cornerSmoothing: 1 }
    const [even] = drawn('RECTANGLE', { ...box, cornerRadius: 10 })
    expect(even).toStartWith('<path d="M80 0C')
    expect(even.match(/A10 10 0 0 1/g)).toHaveLength(4)
    const [uneven] = drawn('RECTANGLE', { ...box, independentCorners: true, topLeftRadius: 10 })
    // Only the corner with a radius curves.
    expect(uneven.match(/A/g)).toHaveLength(1)
    expect(uneven).toContain('L0 20C')
  })

  test('a line runs from one end of its box to the other', () => {
    const drawing = drawn('LINE', { width: 100, height: 0, strokes: [line(INK, 2)] })
    // Moved in by half the stroke, which the file has room for.
    expect(drawing[0]).toBe('<g transform="translate(1, 1)">')
    expect(drawing[1]).toStartWith('<line x1="0" y1="0" x2="100" y2="0"')
    expect(drawing[1]).toContain(' stroke="#000000" stroke-width="2"')
  })

  test('a polygon has a point per corner, and a star twice as many', () => {
    const corners = (type: 'POLYGON' | 'STAR', props: Partial<SceneNode>) => {
      const [shape] = drawn(type, { width: 100, height: 100, fills: [solid(RED)], ...props })
      const points = /^<polygon points="([^"]+)" fill="#FF0000"\/>$/.exec(shape)?.[1]
      return points?.split(' ').map((point) => point.split(',').map(Number)) ?? []
    }
    expect(corners('POLYGON', { pointCount: 6 })).toHaveLength(6)
    const star = corners('STAR', { pointCount: 5, starInnerRadius: 0.4 })
    expect(star).toHaveLength(10)
    // Points and notches take turns, the notches two fifths as far from the centre.
    const reach = star.map(([x, y]) => Math.round(Math.hypot(x - 50, y - 50)))
    expect(reach).toEqual([50, 20, 50, 20, 50, 20, 50, 20, 50, 20])
  })

  test('one corner radius rounds a rectangle, and four of them make it a path', () => {
    expect(drawn('RECTANGLE', { ...RED_BOX, cornerRadius: 16 })).toEqual([
      '<rect width="100" height="50" rx="16" ry="16" fill="#FF0000"/>'
    ])
    const corners = {
      topLeftRadius: 10,
      topRightRadius: 0,
      bottomRightRadius: 20,
      bottomLeftRadius: 5
    }
    const [shape] = drawn('RECTANGLE', { ...RED_BOX, independentCorners: true, ...corners })
    expect(shape).toBe(
      '<path d="M10 0L100 0L100 30A20 20 0 0 1 80 50L5 50A5 5 0 0 1 0 45L0 10A10 10 0 0 1 10 0Z"' +
        ' fill="#FF0000"/>'
    )
  })
})

describe('layers with layers in them', () => {
  test.each(['FRAME', 'COMPONENT', 'INSTANCE'] as const)(
    'a %s draws itself, then its visible layers where they are',
    (type) => {
      const page = new SVGPage()
      const card = page.add(type, { ...BOX, fills: [solid(GREEN)], clipsContent: false })
      page.add('RECTANGLE', { ...RED_BOX, x: 10, y: 20 }, card)
      page.add('RECTANGLE', { ...BOX, fills: [solid(BLUE)], visible: false }, card)
      expect(page.drawing(card)).toEqual([
        '<g>',
        '<rect width="100" height="50" fill="#00FF00"/>',
        '<g transform="translate(10, 20)">',
        RED_RECT,
        '</g>',
        '</g>'
      ])
    }
  )

  test('a frame that clips cuts its layers at its box', () => {
    const page = new SVGPage()
    const frame = page.add('FRAME', { ...BOX, clipsContent: true, fills: [solid(GREEN)] })
    page.add('RECTANGLE', { width: 200, height: 200, fills: [solid(RED)] }, frame)
    const drawing = page.drawing(frame)
    const id = /<clipPath id="([^"]+)">/.exec(drawing.join(''))?.[1]
    expect(id).toBeString()
    expect(drawing.slice(drawing.indexOf(`<clipPath id="${id}">`)).slice(1, 3)).toEqual([
      '<rect width="100" height="50"/>',
      '</clipPath>'
    ])
    const content = drawing.slice(drawing.indexOf(`<g clip-path="url(#${id})">`))
    expect(content[1]).toBe('<rect width="200" height="200" fill="#FF0000"/>')
  })

  test('a section draws its box', () => {
    expect(drawn('SECTION', RED_BOX).join('')).toMatch(
      /<rect width="100" height="50"[^>]* fill="#FF0000"/
    )
  })

  test('a group draws only what is in it', () => {
    const page = new SVGPage()
    const group = page.add('GROUP', BOX)
    page.add('RECTANGLE', RED_BOX, group)
    expect(page.drawing(group)).toEqual([RED_RECT])
  })
})

describe('how a layer is placed and blended', () => {
  const rect = (props: Partial<SceneNode>) => drawn('RECTANGLE', { ...RED_BOX, ...props }).join('')

  test('it turns around its centre', () => {
    const turned = rect({ width: 40, height: 40, rotation: 90 })
    expect(turned).toContain('rotate(90, 20, 20)')
  })

  test('it is mirrored within its box', () => {
    expect(rect({ flipX: true })).toMatch(/translate\(100, 0\) scale\(-1, 1\)/)
    expect(rect({ flipY: true })).toMatch(/translate\(0, 50\) scale\(1, -1\)/)
  })

  test('opacity and blend mode are written when they change something', () => {
    expect(rect({})).toBe(RED_RECT)
    expect(rect({ opacity: 0.5 })).toContain(' opacity="0.5"')
    expect(rect({ blendMode: 'MULTIPLY' })).toContain(' style="mix-blend-mode: multiply"')
  })
})

describe('strokes', () => {
  const stroke = (extra: Parameters<typeof line>[2]) =>
    drawn('RECTANGLE', { ...BOX, fills: [], strokes: [line(RED, 3, extra)] }).join('')

  test('take their color, weight and opacity', () => {
    expect(stroke({})).toContain(' stroke="#FF0000" stroke-width="3"')
    expect(stroke({})).not.toContain('stroke-opacity')
    expect(stroke({ opacity: 0.5 })).toContain(' stroke-opacity="0.5"')
  })

  test('take their dashes, cap and join', () => {
    const styled = stroke({ dashPattern: [5, 3], cap: 'ROUND', join: 'BEVEL' })
    expect(styled).toContain(' stroke-dasharray="5 3"')
    expect(styled).toContain(' stroke-linecap="round"')
    expect(styled).toContain(' stroke-linejoin="bevel"')
    expect(stroke({})).not.toMatch(/dasharray|linecap|linejoin/)
  })
})

describe('gradient fills', () => {
  const stops = [
    { position: 0, color: RED },
    { position: 1, color: BLUE }
  ]
  const paint = (type: Fill['type'], gradientTransform: Fill['gradientTransform']) =>
    drawn('RECTANGLE', {
      width: 100,
      height: 60,
      fills: [{ ...solid(INK), type, gradientStops: stops, gradientTransform }]
    }).join('')
  const across = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }

  test('a linear one runs across the middle, stop by stop', () => {
    const drawing = paint('GRADIENT_LINEAR', across)
    expect(drawing).toMatch(/<linearGradient [^>]*x1="0" y1="0.5" x2="1" y2="0.5"/)
    expect(drawing).not.toContain('gradientTransform')
    expect(drawing).toContain('<stop offset="0%" stop-color="#FF0000"/>')
    expect(drawing).toContain('<stop offset="100%" stop-color="#0000FF"/>')
    const id = /<linearGradient id="([^"]+)"/.exec(drawing)?.[1]
    expect(id).toBe('grad0')
    expect(drawing).toContain(`<rect width="100" height="60" fill="url(#${id})"/>`)
  })

  test('one that is turned keeps its transform, inverted as SVG wants it', () => {
    const down = { m00: 0, m01: 1, m02: 0, m10: -1, m11: 0, m12: 1 }
    expect(paint('GRADIENT_LINEAR', down)).toContain('gradientTransform="matrix(0 1 -1 0 1 0)"')
  })

  test('its opacity and that of its stops are each counted once', () => {
    const gradientStops = [
      { color: { ...RED, a: 0.5 }, position: 0 },
      { color: BLUE, position: 1 }
    ]
    const fill = {
      ...solid(RED),
      type: 'GRADIENT_LINEAR' as const,
      opacity: 0.4,
      gradientStops,
      gradientTransform: across
    }
    const drawing = drawn('RECTANGLE', { ...BOX, fills: [fill] }).join('')
    expect(drawing).toContain('stop-color="#FF0000" stop-opacity="0.2"')
    expect(drawing).toContain('stop-color="#0000FF" stop-opacity="0.4"')
    expect(drawing).not.toContain('fill-opacity')
  })

  test('a radial one is a gradient of its own kind', () => {
    const drawing = paint('GRADIENT_RADIAL', across)
    const id = /<radialGradient id="([^"]+)"/.exec(drawing)?.[1]
    expect(id).toBeString()
    expect(drawing).toContain(`fill="url(#${id})"`)
  })
})

describe('effects', () => {
  function filter(props: Parameters<typeof effect>[1], type: Parameters<typeof effect>[0]) {
    const drawing = drawn('RECTANGLE', { ...RED_BOX, effects: [effect(type, props)] }).join('')
    const [, id, content] = /<filter id="([^"]+)"[^>]*>(.*)<\/filter>/.exec(drawing) ?? []
    expect(drawing).toContain(` filter="url(#${id})"`)
    return content
  }

  test('a drop shadow is moved by its offset and blurred by half its radius', () => {
    const offset = { x: 3, y: 4 }
    const shadow = filter({ offset, radius: 8, color: { ...INK, a: 0.25 } }, 'DROP_SHADOW')
    expect(shadow).toMatch(/<feOffset [^>]*dx="3" dy="4"/)
    expect(shadow).toMatch(/<feGaussianBlur [^>]*stdDeviation="4"/)
    expect(shadow).toContain('<feFlood flood-color="#000000" flood-opacity="0.25"')
  })

  test('a spread grows a drop shadow and narrows the opening of an inner one', () => {
    expect(filter({ spread: 6 }, 'DROP_SHADOW')).toContain('operator="dilate" radius="6"')
    expect(filter({ spread: 6 }, 'INNER_SHADOW')).toContain('operator="erode" radius="6"')
    expect(filter({ spread: -6 }, 'DROP_SHADOW')).toContain('operator="erode" radius="6"')
  })

  test('several shadows are cast by the layer alone, the first on top', () => {
    const shadows = [1, 2].map((x) => effect('DROP_SHADOW', { offset: { x, y: 0 } }))
    const drawing = drawn('RECTANGLE', { ...RED_BOX, effects: shadows }).join('')
    expect(drawing).toContain('<feOffset in="outline" dx="1"')
    expect(drawing).toContain('<feOffset in="outline" dx="2"')
    const order = [...drawing.matchAll(/<feMergeNode in="([^"]+)"/g)].map(([, step]) => step)
    expect(order).toEqual(['shadow1', 'shadow0', 'SourceGraphic'])
  })

  test('a drop shadow does not show through a translucent box', () => {
    const effects = [effect('DROP_SHADOW', { radius: 8 })]
    const seen = (opacity: number) =>
      drawn('RECTANGLE', { ...BOX, effects, fills: [{ ...solid(RED), opacity }] }).join('')
    expect(seen(0.5)).toContain('in2="outline" operator="out"')
    expect(seen(1)).not.toContain('operator="out"')
  })

  test('the room of a filter holds all its shadow, around a flat line too', () => {
    const effects = [effect('DROP_SHADOW', { offset: { x: 0, y: 10 }, radius: 20, spread: 5 })]
    for (const height of [50, 0]) {
      const drawing = drawn('RECTANGLE', { ...RED_BOX, height, effects }).join('')
      const room = /<filter [^>]*x="(\S+)" y="(\S+)" width="(\S+)" height="(\S+)"/.exec(drawing)
      const [x, y, wide, high] = (room ?? []).slice(1).map(Number)
      // Three standard deviations of 10 and the spread on each side, and the offset below.
      expect(x).toBeLessThanOrEqual(-35)
      expect(y).toBeLessThanOrEqual(-25)
      expect(x + wide).toBeGreaterThanOrEqual(135)
      expect(y + high).toBeGreaterThanOrEqual(height + 45)
    }
  })

  test('a progressive blur goes from one strength to the other along its ramp', () => {
    const blur = filter(
      {
        radius: 20,
        blurType: 'PROGRESSIVE',
        startRadius: 4,
        startOffset: { x: 0, y: 0.5 },
        endOffset: { x: 1, y: 0.5 }
      },
      'LAYER_BLUR'
    )
    expect(blur).toMatch(/stdDeviation="2" [^>]*\/><feGaussianBlur [^>]*stdDeviation="10"/)
    const ramp = decodeURIComponent(
      /<feImage href="data:image\/svg\+xml,([^"]+)"/.exec(blur)?.[1] ?? ''
    )
    expect(ramp).toContain('x1="0" y1="25" x2="100" y2="25"')
  })

  test('a layer blur blurs by half its radius', () => {
    expect(filter({ radius: 10 }, 'LAYER_BLUR')).toContain('stdDeviation="5"')
  })

  test('an inner shadow is what a moved, blurred copy leaves of the shape', () => {
    const shadow = filter({ offset: { x: 2, y: 6 }, radius: 4 }, 'INNER_SHADOW')
    expect(shadow).toMatch(/<feOffset [^>]*dx="2" dy="6"/)
    expect(shadow).toMatch(/<feGaussianBlur [^>]*stdDeviation="2"/)
    expect(shadow).toContain('<feComposite')
  })
})

describe('text', () => {
  test('is written in its font, on its baseline', () => {
    const text = { text: 'Hello', fontSize: 18, fontWeight: 700, fontFamily: 'Inter' }
    expect(drawn('TEXT', { ...RED_BOX, ...text })).toEqual([
      '<g>',
      '<text x="0" y="18" font-family="Inter" font-size="18" font-weight="700" fill="#FF0000">' +
        'Hello</text>',
      '</g>'
    ])
  })

  test('right-to-left text aligned left ends at the layer’s far edge', () => {
    const rtl = { text: 'مرحبا', textDirection: 'RTL', textAlignHorizontal: 'LEFT' } as const
    const text = drawn('TEXT', { ...RED_BOX, ...rtl }).join('')
    expect(text).toContain(' direction="rtl" text-anchor="end"')
    expect(text).toContain(' x="100"')
  })

  test('has a span for each style in it', () => {
    const runs = [
      { start: 0, length: 6, style: {} },
      { start: 6, length: 4, style: { fontWeight: 700 } }
    ]
    const drawing = drawn('TEXT', { ...RED_BOX, text: 'Hello bold', styleRuns: runs }).join('')
    expect(drawing).toMatch(/<tspan>Hello <\/tspan>\s*<tspan font-weight="700">bold<\/tspan>/)
  })
})
