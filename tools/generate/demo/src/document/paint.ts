import {
  backgroundBlur,
  type BaseProps,
  dropShadow,
  Ellipse,
  Frame,
  innerShadow,
  layerBlur,
  linearGradient,
  radialGradient,
  Rectangle,
  solid,
  type TreeNode
} from '@kalka/design-jsx'
import type { SceneGraph } from '@kalka/scene-graph'

import { ACCENT, board, column, draw, label, note, row, specimen, text, title } from './kit.ts'

const SKY = '#38BDF8'
const AMBER = '#FBBF24'

/** The place of an artwork: only what is inside has a fixed position. */
const CANVAS = { w: 232, h: 104 }

const painted = (...fills: NonNullable<BaseProps['fills']>) =>
  Rectangle({ ...CANVAS, rounded: 12, fills })
const canvas = (children: TreeNode[], props: BaseProps = {}) =>
  Frame({ ...CANVAS, ...props, children })

/** A plain tile next to one that has something more. */
function beforeAfter(change: BaseProps): TreeNode {
  const tile: BaseProps = { w: 72, h: 72, rounded: 16, bg: ACCENT }
  return canvas([Rectangle(tile), Rectangle({ ...tile, ...change })], {
    flex: 'row',
    gap: 32,
    justify: 'center',
    items: 'center'
  })
}

const circle = (x: number, bg: string, blendMode: BaseProps['blendMode']) =>
  Ellipse({ x, y: 12, w: 80, h: 80, bg, blendMode })

const indigoToSky: Parameters<typeof linearGradient>[0] = [
  [ACCENT, 0],
  [SKY, 1]
]

/** The examples of each group: a caption, and what it is about. */
const GROUPS: Record<string, Record<string, [caption: string, artwork: TreeNode]>> = {
  '01 / PAINT · THE SAME PALETTE, DIFFERENT FILLS': {
    'Linear gradient': [
      'Indigo to sky, across a flat surface.',
      painted(linearGradient(indigoToSky))
    ],
    'Radial gradient': [
      'The same stops, radiating from the center.',
      painted(radialGradient(indigoToSky))
    ],
    'Layered fills': [
      'A warm Overlay fill above the gradient.',
      painted(linearGradient(indigoToSky), solid(AMBER, { blendMode: 'OVERLAY', opacity: 0.65 }))
    ]
  },
  '02 / DEPTH · UNCHANGED GEOMETRY, DIFFERENT SHADOWS': {
    'Drop shadow': [
      'Flat on the left; an outer shadow on the right.',
      beforeAfter({ effects: [dropShadow({ y: 6, radius: 10, color: '#17255440' })] })
    ],
    'Inner shadow': [
      'The shadow stays inside the second shape.',
      beforeAfter({ effects: [innerShadow({ y: 5, radius: 10, color: '#172554AA' })] })
    ],
    'Combined depth': [
      'Outer and inner shadows on the same shape.',
      beforeAfter({
        effects: [
          dropShadow({ y: 6, radius: 10, color: '#17255440' }),
          innerShadow({ y: 3, radius: 6, color: '#FFFFFF77' })
        ]
      })
    ]
  },
  '03 / BLUR · KNOW WHAT IS BEING SOFTENED': {
    'Layer blur': [
      'Only the right-hand shape is blurred.',
      beforeAfter({ effects: [layerBlur(6)] })
    ],
    'Background blur': [
      'A translucent pane softens the stripes behind it.',
      canvas(
        [
          ...[ACCENT, SKY, ACCENT, SKY].map((bg, index) =>
            Rectangle({ x: index * 58, y: 0, w: 58, h: 104, bg })
          ),
          Rectangle({
            name: 'Frosted pane',
            x: 40,
            y: 16,
            w: 152,
            h: 72,
            rounded: 10,
            bg: '#FFFFFF55',
            effects: [backgroundBlur(10)]
          })
        ],
        { overflow: 'hidden', rounded: 12 }
      )
    ],
    'Text shadow': [
      'An effect on live glyphs, not a raster image.',
      canvas(
        [
          text('Still editable', 32, {
            weight: 600,
            color: ACCENT,
            effects: [dropShadow({ y: 4, radius: 5, color: '#17255466' })]
          })
        ],
        { flex: 'col', justify: 'center' }
      )
    ]
  },
  '04 / COMPOSITION · BLENDING, MASKING, AND CORNERS': {
    'Multiply + Screen': [
      'Overlapping layers retain their blend modes.',
      canvas([
        circle(24, '#3B82F6', 'MULTIPLY'),
        circle(76, '#F43F5E', 'MULTIPLY'),
        circle(128, AMBER, 'SCREEN')
      ])
    ],
    'Alpha mask': [
      'The ellipse masks the following stripe layers.',
      canvas([
        Ellipse({
          name: 'Editable mask',
          x: 64,
          y: 4,
          w: 104,
          h: 96,
          bg: '#FFFFFF',
          mask: 'alpha'
        }),
        ...[ACCENT, SKY, AMBER].map((bg, index) =>
          Rectangle({ x: 44, y: 4 + index * 32, w: 144, h: 32, bg })
        )
      ])
    ],
    'Independent corners': [
      'Equal corners versus alternating corner radii.',
      beforeAfter({ roundedTL: 28, roundedTR: 4, roundedBR: 28, roundedBL: 4 })
    ]
  }
}

/** Fills, shadows, blurs and masks on the same few shapes. */
export async function drawPaint(graph: SceneGraph, pageId: string): Promise<void> {
  const groups = Object.entries(GROUPS).map(([heading, examples]) => {
    const specimens = Object.entries(examples).map(([name, [caption, artwork]]) =>
      specimen(name, caption, { p: 16 }, [artwork])
    )
    return column(heading, { gap: 16 }, [
      label(heading),
      row('Editable comparisons', { gap: 24 }, specimens)
    ])
  })
  const hint =
    'Select the actual shape or text layer to inspect its fills and effects. Every example stays editable.'
  const heading = title('Same shapes. Different possibilities.')
  await draw(graph, pageId, board('Paint and effects', [heading, ...groups, note(hint)]))
}
