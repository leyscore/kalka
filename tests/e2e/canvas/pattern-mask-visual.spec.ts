import { test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { gradientPaint, imagePaint, solidPaint, strokeWith } from '#tests/helpers/editor/paint'
import { expectPicture, SHAPES_ONLY, storePatchwork } from '#tests/helpers/editor/picture'
import { useEditor, type LayerPlan } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

type Channels = Parameters<typeof solidPaint>

const RED: Channels = [0.96, 0.35, 0.35]
const TEAL: Channels = [0.08, 0.73, 0.73]
const PURPLE: Channels = [0.58, 0.27, 0.95]

/** A border that lets some of what is under it through. */
function veil([r, g, b]: Channels, a: number) {
  return { ...strokeWith(solidPaint(r, g, b), 2, { align: 'INSIDE' }), color: { r, g, b, a } }
}

/** A dark card, for what a mask lets through to stand out. */
function darkCard(name: string, width: number, x: number, holds: LayerPlan[]): LayerPlan {
  return {
    ...box(name, width, 130, x, 76),
    type: 'FRAME',
    cornerRadius: 18,
    fills: [solidPaint(0.08, 0.1, 0.18)],
    holds
  }
}

test('a layer is papered with copies of another layer', async () => {
  const orange = solidPaint(0.96, 0.35, 0.12)
  const { Dot } = await editor.arrange([
    { ...box('Dot', 18, 18, -1000, -1000), type: 'ELLIPSE', visible: false, fills: [orange] }
  ])
  await editor.arrange([
    {
      ...box('Papered', 240, 150, 84, 80),
      cornerRadius: 18,
      fills: [
        {
          ...orange,
          type: 'PATTERN',
          sourceNodeId: Dot,
          patternTileType: 'HORIZONTAL_HEXAGONAL',
          scale: 1.25,
          patternSpacing: { x: 0.45, y: 0.35 },
          horizontalAlignment: 'CENTER',
          verticalAlignment: 'CENTER'
        }
      ],
      strokes: [veil([0.08, 0.1, 0.18], 0.18)]
    }
  ])
  await expectPicture(editor, 'pattern-fills-from-source-nodes', SHAPES_ONLY)
})

test('an image tiles at its own size, and masks show what lies under their light', async () => {
  const tile = await storePatchwork(
    editor,
    [32, 32],
    [
      ['#111827', 0, 0, 32, 32],
      ['#f97316', 0, 0, 16, 16],
      ['#38bdf8', 16, 16, 16, 16],
      ['#facc15', 20, 4, 8, 8]
    ]
  )
  const white = solidPaint(1, 1, 1)
  const stripes: Channels[] = [RED, [0.96, 0.64, 0.16], TEAL, [0.23, 0.51, 0.96], PURPLE]

  await editor.arrange([
    {
      ...box('Tiled', 180, 130, 80, 76),
      cornerRadius: 18,
      fills: [
        {
          ...imagePaint(tile, 'TILE'),
          // Only a cropped image uses this, as in Figma: the tiles stay 32 px wide.
          imageTransform: { m00: 3, m01: 0, m02: 0, m10: 0, m11: 3, m12: 0 }
        }
      ],
      strokes: [veil([1, 1, 1], 0.85)]
    },
    darkCard('Luminance mask stack visual', 240, 320, [
      {
        ...box('Dark to light', 192, 90, 24, 20),
        isMask: true,
        maskType: 'LUMINANCE',
        fills: [gradientPaint('GRADIENT_LINEAR', [0, 0, 0], [1, 1, 1])]
      },
      ...stripes.map((color, index) => ({
        ...box(`Stripe ${index + 1}`, 34, 90, 24 + index * 38, 20),
        fills: [solidPaint(...color)]
      }))
    ]),
    darkCard('Consecutive mask stack visual', 220, 620, [
      ...[18, 90].map((x) => ({
        ...box(`Mask at ${x}`, 112, 98, x, 16),
        type: 'ELLIPSE' as const,
        isMask: true,
        fills: [white]
      })),
      {
        ...box('Behind both', 184, 98, 18, 16),
        fills: [gradientPaint('GRADIENT_LINEAR', RED, TEAL, PURPLE)]
      }
    ])
  ])
  await expectPicture(editor, 'luminance-masks-and-transformed-tile-fills', SHAPES_ONLY)
})
