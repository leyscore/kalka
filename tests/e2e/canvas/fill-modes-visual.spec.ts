import { readFile } from 'node:fs/promises'

import { test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { gradientPaint, imagePaint, solidPaint, strokeWith } from '#tests/helpers/editor/paint'
import {
  expectPicture,
  SHAPES_ONLY,
  storeImage,
  storePatchwork
} from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

const GRADIENTS = [
  'GRADIENT_LINEAR',
  'GRADIENT_RADIAL',
  'GRADIENT_ANGULAR',
  'GRADIENT_DIAMOND'
] as const
const IMAGE_FITS = ['FILL', 'FIT', 'TILE', 'CROP'] as const

/** The left edge of the four samples of a row. */
const column = (index: number) => 84 + index * 116

test('a picture made to fit is shown whole, over the background around it', async () => {
  const portrait = await storeImage(
    editor,
    new Uint8Array(await readFile('tests/fixtures/vectorize/pilot_avatar.png'))
  )
  await editor.arrange([
    {
      ...box('Background', 320, 222, 80, 80),
      cornerRadius: 16,
      fills: [solidPaint(241 / 255, 245 / 255, 249 / 255)]
    },
    { ...box('Portrait', 204, 202, 138, 90), fills: [imagePaint(portrait, 'FIT')] }
  ])
  await expectPicture(editor, 'fit-avatar-clipboard-fixture', SHAPES_ONLY)
})

test('each kind of gradient, and each way for an image to fill a layer', async () => {
  // Four quarters of a different color, so that a flip or a shift shows.
  const quarters = await storePatchwork(
    editor,
    [48, 32],
    [
      ['#ef4444', 0, 0, 24, 16],
      ['#3b82f6', 24, 0, 24, 16],
      ['#14b8a6', 0, 16, 24, 16],
      ['#facc15', 24, 16, 24, 16]
    ],
    '#111827'
  )
  const edge = { ...strokeWith(solidPaint(1, 1, 1), 2, { align: 'INSIDE' }) }
  edge.color = { r: 1, g: 1, b: 1, a: 0.9 }

  await editor.arrange([
    {
      ...box('Gradient and Image Backdrop', 700, 250, 56, 52),
      type: 'FRAME',
      cornerRadius: 22,
      fills: [solidPaint(0.95, 0.95, 0.97)]
    },
    ...GRADIENTS.map((kind, index) => ({
      ...box(kind, 92, 72, column(index), 84),
      cornerRadius: 16,
      fills: [gradientPaint(kind, [0.23, 0.51, 0.96], [0.58, 0.27, 0.95, 0.55], [0.08, 0.73, 0.73])]
    })),
    { ...box('Tall, to fit', 140, 172, 568, 84), fills: [imagePaint(quarters, 'FIT')] },
    ...IMAGE_FITS.map((fit, index) => ({
      ...box(fit, 92, 72, column(index), 184),
      cornerRadius: 14,
      fills: [
        {
          ...imagePaint(quarters, fit),
          // The middle half of the image, both ways.
          ...(fit === 'CROP' && {
            imageTransform: { m00: 0.5, m01: 0, m02: 0.25, m10: 0, m11: 0.5, m12: 0.25 }
          })
        }
      ],
      strokes: [edge]
    }))
  ])
  await expectPicture(editor, 'gradients-and-image-fill-modes', SHAPES_ONLY)
})
