import { expect, test } from '@playwright/test'

import { lightUp, stateOf, whileDragging } from '#tests/helpers/editor/gesture'
import { box, evenPadding } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture, TO_THE_PIXEL } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'

// As in Figma desktop 126: dots go around the layers that an auto layout frame places, when the
// frame is under the pointer or one of them alone is selected. Plain frames have none, and they
// go away while a layer moves.

const editor = useEditor('/?test&no-chrome&no-rulers')

const picture = (name: string) =>
  expectPicture(editor, `layout-outlines-${name}`, TO_THE_PIXEL, [700, 460])

/** A card in auto layout with a title, a row of two chips and a button, beside a plain frame. */
function twoCards() {
  const white = [solidPaint(1, 1, 1)]
  const grey = [solidPaint(0.85, 0.85, 0.9)]
  const chip = { fills: [solidPaint(0.9, 0.6, 0.3)] }
  return editor.arrange([
    {
      ...box('Card', 240, 300, 60, 60),
      type: 'FRAME',
      fills: white,
      layoutMode: 'VERTICAL',
      itemSpacing: 16,
      ...evenPadding(24),
      holds: [
        { ...box('Title', 192, 40, 24, 24), fills: grey },
        {
          ...box('Row', 192, 60, 24, 80),
          type: 'FRAME',
          fills: [solidPaint(0.95, 0.95, 0.97)],
          layoutMode: 'HORIZONTAL',
          itemSpacing: 10,
          ...evenPadding(10),
          holds: [
            { ...box('First chip', 50, 40, 10, 10), ...chip },
            { ...box('Second chip', 50, 40, 70, 10), ...chip }
          ]
        },
        { ...box('Button', 192, 40, 24, 156), fills: [solidPaint(0.2, 0.4, 1)] }
      ]
    },
    {
      ...box('Plain', 240, 300, 360, 60),
      type: 'FRAME',
      fills: white,
      holds: [{ ...box('Loose', 192, 40, 24, 24), fills: grey }]
    }
  ])
}

for (const [frame, story] of [
  ['Card', 'the layers it places, and not what those hold'],
  ['Row', 'its own chips, though it is placed itself'],
  ['Plain', 'nothing, for it places nothing']
] as const) {
  test(`${frame} under the pointer dots ${story}`, async () => {
    const cards = await twoCards()
    await lightUp(editor, cards[frame])
    await picture(`hovered-${frame.toLowerCase()}`)
  })
}

test('a selected layer dots the frame that places it, until it is dragged', async () => {
  const { Title } = await twoCards()
  await editor.select(Title)
  await editor.canvas.waitForRender()
  await picture('selected-child')

  const middle = { x: 180, y: 104 }
  await whileDragging(editor, middle, { x: middle.x + 4, y: middle.y + 4 }, async () => {
    expect(await stateOf(editor, 'transforming')).toBe(true)
    await picture('moving-child')
  })
  expect(await stateOf(editor, 'transforming')).toBe(false)
})
