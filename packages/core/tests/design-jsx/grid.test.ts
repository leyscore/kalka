import { expect, test } from 'bun:test'

import { renderJSX } from '@kalka/core/design-jsx'
import { SceneGraph } from '@kalka/scene-graph'

test('a repeat() grid places its cells in equal columns, not collapsed ones', async () => {
  const [columns, gap, side] = [7, 4, 36]
  const graph = new SceneGraph()
  const [calendar] = await renderJSX(
    graph,
    `<Frame grid columns="repeat(${columns}, 1fr)" gap={${gap}} w={280}>
      ${`<Frame w={20} h={${side}} />`.repeat(2 * columns)}
    </Frame>`
  )
  const days = graph.getChildren(calendar.id)
  const rows = [days.slice(0, columns), days.slice(columns)]
  expect(rows.map((row) => row.length)).toEqual([columns, columns])

  const step = (280 + gap) / columns
  for (const [index, row] of rows.entries()) {
    for (const [column, day] of row.entries()) {
      // The browser lays boxes out in sixty-fourths of a pixel.
      expect(day.x).toBeCloseTo(column * step, 1)
      expect([day.y, day.height]).toEqual([index * (side + gap), side])
    }
  }
})
