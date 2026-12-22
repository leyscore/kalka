import { expect, test } from '@playwright/test'

import { evenPadding, place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'
import { measureInteraction } from '#tests/helpers/performance/interaction'

const editor = useEditor('/')

test('dragging a nested card uses repaint-only position previews', async () => {
  const labels = Array.from({ length: 20 }, (_, row) =>
    textLayer(`Label ${row}`, { x: 16, y: 16 + row * 20, width: 180, height: 18 })
  )
  const { Card } = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Card',
      ...place(100, 100, 260, 160),
      layoutMode: 'VERTICAL',
      itemSpacing: 8,
      ...evenPadding(16),
      holds: labels
    }
  ])
  await editor.select(Card)

  // The press lands on the first label: the padding of a selected frame drags the padding.
  const work = await measureInteraction(editor.page, () =>
    editor.drag({ x: 200, y: 125 }, { x: 300, y: 165 }, 20)
  )
  expect(await editor.layer(Card)).toMatchObject({ x: 200, y: 140 })
  expect(work.storeUpdateCount).toBeLessThanOrEqual(1)
  expect(work.graphUpdateCount).toBeLessThanOrEqual(labels.length + 5)
  expect(work.repaintCount).toBeGreaterThan(0)
})
