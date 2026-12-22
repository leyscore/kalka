import { expect, test } from '@playwright/test'

import { shadow, solid, usePanel, type Sketch } from '#tests/helpers/panel'

const bench = usePanel('/?test&no-chrome&no-rulers')

const WHITE = solid(1, 1, 1)
const BLUE = solid(0.23, 0.51, 0.96)
const NIGHT = solid(0.08, 0.1, 0.18)
const VIOLET = solid(0.58, 0.27, 0.95)
const TEAL = solid(0.08, 0.73, 0.73)
const YELLOW = solid(0.98, 0.75, 0.18)

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
const black = (a: number) => ({ r: 0, g: 0, b: 0, a })

function card(...effects: Sketch['effects'] & object): Sketch {
  return {
    type: 'FRAME',
    name: 'Card',
    ...at(80, 80, 200, 120),
    cornerRadius: 12,
    fills: [WHITE],
    effects
  }
}
const grey = (sketch: Sketch): Sketch => ({ ...sketch, fills: [solid(0.96, 0.96, 0.97)] })
const inner = (a: number, y: number, radius: number, spread = 0) =>
  shadow({ type: 'INNER_SHADOW', color: black(a), offset: { x: 0, y }, radius, spread })

/** What each effect draws; a frame's name shows above it, by the name of its picture. */
const PICTURES: Record<string, { draws: string; layers: Sketch[] }> = {
  'drop-shadow-white-card': {
    draws: 'drop shadow on white card',
    layers: [card(shadow({ radius: 16 }))]
  },
  'drop-shadow-with-spread': {
    draws: 'drop shadow with spread',
    layers: [card(shadow({ color: { ...BLUE.color, a: 0.3 }, spread: 8 }))]
  },
  'inner-shadow': { draws: 'inner shadow', layers: [grey(card(inner(0.15, 2, 8)))] },
  'inner-shadow-with-spread': {
    draws: 'inner shadow with spread',
    layers: [grey(card(inner(0.2, 2, 8, 4)))]
  },
  'blend-modes': {
    draws: 'blend modes',
    layers: [
      {
        type: 'FRAME',
        name: 'Blend Backdrop',
        ...at(64, 64, 324, 180),
        cornerRadius: 20,
        fills: [solid(0.95, 0.95, 0.97)]
      },
      {
        type: 'RECTANGLE',
        ...at(96, 96, 96, 96),
        cornerRadius: 20,
        fills: [solid(1, 0.23, 0.2, 0.95)]
      },
      {
        type: 'RECTANGLE',
        ...at(144, 96, 96, 96),
        cornerRadius: 20,
        fills: [solid(0.12, 0.45, 1, 0.92)],
        blendMode: 'MULTIPLY'
      },
      {
        type: 'ELLIPSE',
        ...at(212, 92, 104, 104),
        fills: [solid(0.05, 0.75, 0.45, 0.8)],
        blendMode: 'SCREEN'
      },
      {
        type: 'RECTANGLE',
        ...at(280, 112, 56, 56),
        cornerRadius: 14,
        fills: [YELLOW, { ...solid(0.58, 0.27, 0.95, 0.86), blendMode: 'OVERLAY' }]
      }
    ]
  },
  'alpha-mask-stack': {
    draws: 'alpha mask stack',
    layers: [
      {
        type: 'FRAME',
        name: 'Mask Backdrop',
        ...at(64, 64, 324, 180),
        cornerRadius: 20,
        fills: [NIGHT],
        children: [
          { type: 'RECTANGLE', ...at(24, 24, 58, 132), cornerRadius: 12, fills: [YELLOW] },
          {
            type: 'ELLIPSE',
            ...at(104, 28, 152, 112),
            fills: [WHITE],
            isMask: true,
            maskType: 'ALPHA'
          },
          { type: 'RECTANGLE', ...at(78, 34, 220, 38), rotation: -12, fills: [TEAL] },
          { type: 'RECTANGLE', ...at(88, 86, 222, 42), rotation: -12, fills: [VIOLET] },
          {
            type: 'RECTANGLE',
            ...at(98, 136, 222, 42),
            rotation: -12,
            fills: [solid(1, 0.23, 0.43)]
          }
        ]
      }
    ]
  },
  'smoothed-corners-with-blended-shadow': {
    draws: 'smoothed corners with blended shadow',
    layers: [
      {
        type: 'FRAME',
        name: 'Smooth Rectangle Backdrop',
        ...at(64, 64, 272, 168),
        cornerRadius: 20,
        fills: [NIGHT]
      },
      {
        type: 'RECTANGLE',
        ...at(92, 92, 112, 88),
        cornerRadius: 28,
        cornerSmoothing: 0.75,
        fills: [VIOLET],
        effects: [
          shadow({
            color: { r: 0.56, g: 0.33, b: 1, a: 0.72 },
            offset: { x: 0, y: 0 },
            radius: 28,
            blendMode: 'SCREEN'
          })
        ]
      },
      {
        type: 'RECTANGLE',
        ...at(212, 92, 92, 88),
        independentCorners: true,
        topLeftRadius: 34,
        topRightRadius: 10,
        bottomRightRadius: 34,
        bottomLeftRadius: 10,
        cornerSmoothing: 1,
        fills: [TEAL],
        strokes: [{ ...solid(1, 1, 1, 0.8), weight: 2, align: 'INSIDE' }],
        effects: [inner(0.28, 3, 8)]
      }
    ]
  },
  'drop-shadow-ellipse': {
    draws: 'drop shadow on ellipse',
    layers: [
      {
        type: 'ELLIPSE',
        ...at(100, 80, 160, 160),
        fills: [solid(0.38, 0.35, 0.95)],
        effects: [shadow({ color: black(0.3), offset: { x: 0, y: 6 }, radius: 20 })]
      }
    ]
  },
  'combined-drop-inner-shadow': {
    draws: 'combined drop and inner shadow',
    layers: [card(shadow({ color: black(0.15), radius: 16 }), inner(0.08, 1, 2))]
  },
  'text-drop-shadow': {
    draws: 'text drop shadow on glyphs',
    layers: [
      {
        type: 'TEXT',
        ...at(60, 120, 300, 50),
        text: 'Shadow',
        fontFamily: 'Inter',
        fontSize: 40,
        fontWeight: 700,
        fills: [solid(0, 0, 0)],
        effects: [shadow({ color: { ...BLUE.color, a: 0.6 }, offset: { x: 3, y: 3 }, radius: 6 })]
      }
    ]
  },
  'layer-blur': {
    draws: 'layer blur',
    layers: [
      {
        ...card({
          type: 'LAYER_BLUR',
          color: black(0),
          offset: { x: 0, y: 0 },
          radius: 8,
          spread: 0,
          visible: true
        }),
        type: 'RECTANGLE',
        fills: [BLUE]
      }
    ]
  },
  'invisible-effect': {
    draws: 'invisible effect has no visual impact',
    layers: [
      card(shadow({ color: black(0.5), offset: { x: 0, y: 8 }, radius: 24, visible: false }))
    ]
  }
}

for (const [picture, { draws, layers }] of Object.entries(PICTURES))
  test(draws, async () => {
    const { canvas, page } = bench()
    await canvas.clearCanvas()
    await bench().sketch(...layers)
    if (layers.some(({ type }) => type === 'TEXT')) {
      // Its font may still be on its way.
      await page.waitForTimeout(500)
      await canvas.waitForRender()
    }
    canvas.assertNoErrors()
    expect(await canvas.screenshotCanvasRegion()).toMatchSnapshot(`${picture}.png`)
  })
