import type { Page } from '@playwright/test'

import { solidPaint, strokeWith } from '../editor/paint'
import { editorStore } from '../editor/store'
import { outline } from '../vector-network'

const SHAPE = outline([
  [0, 200],
  [100, 0],
  [200, 200]
])

/** Adds an open path with a sharp top, (200, 400) → (300, 200) → (400, 400), and selects it. */
export async function addPeak(page: Page): Promise<void> {
  const look = {
    name: 'Peak',
    x: 200,
    y: 200,
    width: 200,
    height: 200,
    vectorNetwork: SHAPE,
    strokes: [strokeWith(solidPaint(0, 0, 0), 2)]
  }
  const store = await editorStore(page)
  await store.evaluate((open, peak) => {
    const { id } = open.graph.createNode('VECTOR', open.state.currentPageId, peak)
    open.select([id])
  }, look)
}
