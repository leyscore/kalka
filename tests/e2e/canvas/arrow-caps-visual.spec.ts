import { test } from '@playwright/test'

import type { Stroke } from '@kalka/scene-graph'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint, strokeWith } from '#tests/helpers/editor/paint'
import { expectPicture } from '#tests/helpers/editor/picture'
import { useEditor, type LayerPlan } from '#tests/helpers/editor/session'
import { outline, vectorNetwork, vectorSegment, vectorVertex } from '#tests/helpers/vector-network'

const editor = useEditor('/?test&no-chrome&no-rulers')

const FILLED = 'ARROW_EQUILATERAL'
const OPEN = 'ARROW_LINES'

function ink(weight: number, details?: Partial<Stroke>) {
  return { strokes: [strokeWith(solidPaint(0.08, 0.1, 0.18), weight, details)] }
}

function line(name: string, x: number, y: number, width: number): LayerPlan {
  return { ...box(name, width, 0, x, y), type: 'LINE' }
}

/** An arch 200 px wide between two points at the same height, with a head at its end if asked. */
function arch(endHead?: typeof FILLED) {
  const end = { ...vectorVertex(200, 60), ...(endHead && { strokeCap: endHead }) }
  return vectorNetwork(
    [vectorVertex(0, 60), end],
    [vectorSegment(0, 1, { x: 90, y: -70 }, { x: -90, y: -70 })]
  )
}

/** A peak: up to the middle and down again. */
const peak = (height: number) =>
  outline([
    [0, height],
    [75, 0],
    [150, height]
  ])

test('arrow heads end every open line, whatever draws it, and no closed one', async () => {
  await editor.arrange([
    { ...line('Filled head', 60, 60, 220), strokeCap: FILLED, ...ink(2) },
    { ...line('Open head', 60, 110, 220), strokeCap: OPEN, ...ink(2) },
    { ...line('Heavy', 60, 160, 220), strokeCap: FILLED, ...ink(5) },
    { ...line('Dashed', 60, 216, 220), strokeCap: FILLED, ...ink(2, { dashPattern: [10, 6] }) },
    { ...line('Turned', 330, 60, 150), rotation: 32, strokeCap: OPEN, ...ink(3) },
    {
      ...box('Peak', 150, 70, 330, 170),
      type: 'VECTOR',
      strokeCap: FILLED,
      ...ink(2),
      vectorNetwork: peak(70)
    },
    {
      ...box('Head at one end', 200, 60, 60, 270),
      type: 'VECTOR',
      ...ink(2),
      vectorNetwork: arch(FILLED)
    },
    {
      ...box('Closed, so no heads', 90, 70, 330, 270),
      type: 'VECTOR',
      strokeCap: FILLED,
      ...ink(2),
      vectorNetwork: {
        ...outline(
          [
            [45, 0],
            [90, 70],
            [0, 70]
          ],
          true
        ),
        regions: []
      }
    },
    {
      ...box('Open but filled', 200, 60, 60, 380),
      type: 'VECTOR',
      strokeCap: FILLED,
      ...ink(2),
      fills: [{ ...solidPaint(0.55, 0.75, 0.95), opacity: 0.4 }],
      vectorNetwork: arch()
    },
    {
      ...box('Stroke outside', 150, 50, 330, 390),
      type: 'VECTOR',
      strokeCap: OPEN,
      ...ink(2, { align: 'OUTSIDE' }),
      vectorNetwork: peak(50)
    }
  ])
  // A share of the canvas would hide a lost head: this is less than the smallest one covers.
  await expectPicture(editor, 'arrow-stroke-caps', { maxDiffPixels: 24 })
})
