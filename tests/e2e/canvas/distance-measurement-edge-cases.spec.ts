import { test } from '@playwright/test'

import type { Rect } from '@kalka/scene-graph/primitives'

import { lightUp } from '#tests/helpers/editor/gesture'
import { box } from '#tests/helpers/editor/layout'
import { solidPaint, strokeWith } from '#tests/helpers/editor/paint'
import { expectClip } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'

const editor = useEditor('/?test&no-chrome&no-rulers')

const BLUE = { fills: [solidPaint(0.3, 0.55, 0.95)] }
const ORANGE = { fills: [solidPaint(0.95, 0.55, 0.2)] }

/** Selects layers and has the distances to another one shown, as Alt over it does. */
async function expectDistances(name: string, from: string[], to: string, clip: Rect) {
  await editor.select(...from)
  await lightUp(editor, to)
  const store = await editorStore(editor.page)
  await store.evaluate((open) => {
    open.setMeasurementMode('shallow')
    open.requestRepaint()
  })
  await store.dispose()
  await expectClip(editor, `distance-${name}`, clip)
}

test('from a layer to the frame around it, four distances', async () => {
  const { Frame, Inside } = await editor.arrange([
    {
      ...box('Frame', 260, 210, 60, 70),
      type: 'FRAME',
      fills: [solidPaint(1, 1, 1)],
      strokes: [strokeWith(solidPaint(0.7, 0.7, 0.7), 1, { align: 'INSIDE' })],
      holds: [{ ...box('Inside', 90, 60, 40, 50), ...BLUE }]
    }
  ])
  await expectDistances('containment', [Inside], Frame, { x: 40, y: 40, width: 310, height: 270 })
})

test('from two layers to a turned one, between the boxes around each side', async () => {
  const { One, Two, Turned } = await editor.arrange([
    { ...box('One', 60, 50, 430, 90), ...BLUE },
    { ...box('Two', 60, 50, 500, 160), ...BLUE },
    { ...box('Turned', 110, 70, 660, 120), rotation: 28, ...ORANGE }
  ])
  const clip = { x: 390, y: 40, width: 430, height: 260 }
  await expectDistances('multi-rotation', [One, Two], Turned, clip)
})

test('from a layer to one that it overlaps', async () => {
  const { Under, Over } = await editor.arrange([
    { ...box('Under', 100, 90, 100, 390), ...BLUE },
    { ...box('Over', 110, 80, 160, 430), ...ORANGE }
  ])
  await expectDistances('overlap', [Under], Over, { x: 70, y: 350, width: 240, height: 200 })
})
