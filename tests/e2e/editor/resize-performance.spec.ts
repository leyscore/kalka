import { expect, test } from '@playwright/test'

import { place } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'
import { measureInteraction } from '#tests/helpers/performance/interaction'

const editor = useEditor('/')

test('resizing uses repaint-only previews until mouseup', async () => {
  const { Card } = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Card',
      ...place(100, 100, 240, 140),
      fills: [solidPaint(1, 1, 1)],
      holds: Array.from({ length: 12 }, (_, row) =>
        textLayer(`Label ${row}`, { x: 16, y: 16 + row * 18, width: 160, height: 16 })
      )
    }
  ])
  await editor.select(Card)

  const work = await measureInteraction(
    editor.page,
    () => editor.drag({ x: 340, y: 240 }, { x: 420, y: 290 }, 12),
    Card
  )
  expect(work.storeUpdateCount).toBeLessThanOrEqual(1)
  expect(work.graphUpdateCount).toBeLessThanOrEqual(1)
  expect(work.repaintCount).toBeGreaterThan(0)
  const { width, height } = await editor.layer(Card)
  expect(width).toBeCloseTo(320, 0)
  expect(height).toBeCloseTo(190, 0)
})
