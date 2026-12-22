import { test } from '@playwright/test'

import { placeInstance } from '#tests/helpers/editor/components'
import { lightUp } from '#tests/helpers/editor/gesture'
import { box, evenPadding } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture, TO_THE_PIXEL } from '#tests/helpers/editor/picture'
import { useEditor, type LayerPlan } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

/** A place in the card for each instance to fill as it likes. */
const slotId = (name: string) => `card:${name.toLowerCase()}`

function slot(name: string, height: number, holds: LayerPlan[] = []): LayerPlan {
  return {
    ...box(name, 228, height),
    type: 'FRAME',
    layoutAlignSelf: 'STRETCH',
    fills: [],
    componentPropertyReferences: [{ propertyId: slotId(name), field: 'SLOT_CONTENT' }],
    holds
  }
}

/** Puts a card on the page, its body filled and its footer empty, and an instance beside it. */
async function placeCard() {
  const { Card } = await editor.arrange([
    {
      ...box('Card', 260, 220, 120, 120),
      type: 'COMPONENT',
      fills: [solidPaint(1, 1, 1)],
      layoutMode: 'VERTICAL',
      itemSpacing: 12,
      ...evenPadding(16),
      componentPropertyDefinitions: ['Body', 'Footer'].map((name) => ({
        id: slotId(name),
        name,
        type: 'SLOT',
        defaultValue: ''
      })),
      holds: [
        slot('Body', 96, [
          { ...box('Placeholder', 120, 48), fills: [solidPaint(0.85, 0.88, 0.93)] }
        ]),
        slot('Footer', 64)
      ]
    }
  ])
  return placeInstance(editor, Card, { x: 440, y: 120 })
}

test('a selected instance shows where its slots are, and tints the empty ones', async () => {
  await editor.select(await placeCard())
  await editor.canvas.waitForRender()
  await expectPicture(editor, 'slot-outlines-instance-selected', TO_THE_PIXEL)
})

test('a selected slot, and what it holds under the pointer, are pink', async () => {
  const [body] = (await editor.layer(await placeCard())).childIds
  const [placeholder] = (await editor.layer(body)).childIds
  await editor.select(body)
  await lightUp(editor, placeholder)
  await expectPicture(editor, 'slot-frame-selected', TO_THE_PIXEL)
})
