import type { Page } from '@playwright/test'

import { editorStore } from './editor/store'

/**
 * Fills the page with rows of cards, each a column of ten labels and bars, until there are
 * `count` of those. One card in four has a shadow. The same count always gives the same page.
 */
export async function seedLargeDocument(page: Page, count: number): Promise<void> {
  const store = await editorStore(page)
  await store.evaluate(({ graph, state, requestRender }, wanted) => {
    const PER_CARD = 10
    const STEP = { x: 272, y: 268 }
    const cards = Math.ceil(wanted / PER_CARD)
    const perRow = Math.ceil(Math.sqrt(cards))
    const paint = (r: number, g: number, b: number) => ({
      type: 'SOLID' as const,
      color: { r, g, b, a: 1 },
      opacity: 1,
      visible: true
    })
    const shadow = {
      type: 'DROP_SHADOW' as const,
      color: { r: 0, g: 0, b: 0, a: 0.12 },
      offset: { x: 0, y: 3 },
      radius: 8,
      spread: 0,
      visible: true
    }
    const padding = { paddingTop: 12, paddingRight: 12, paddingBottom: 12, paddingLeft: 12 }

    for (let index = 0; index < cards; index++) {
      const card = graph.createNode('FRAME', state.currentPageId, {
        ...padding,
        name: `Card ${index}`,
        x: (index % perRow) * STEP.x,
        y: Math.floor(index / perRow) * STEP.y,
        width: 240,
        height: 236,
        layoutMode: 'VERTICAL',
        itemSpacing: 8,
        fills: [paint(0.96, 0.97, 0.99)],
        effects: index % 4 === 0 ? [shadow] : []
      })
      const lines = Math.min(PER_CARD, wanted - index * PER_CARD)
      for (let line = 0; line < lines; line++) {
        const place = `${index}-${line}`
        const box = { width: 200, height: 14 }
        if (line % 3 === 0)
          graph.createNode('TEXT', card.id, {
            ...box,
            name: `Label ${place}`,
            text: `Item ${place}`,
            fills: [paint(0.12, 0.14, 0.18)]
          })
        else
          graph.createNode('RECTANGLE', card.id, {
            ...box,
            name: `Bar ${place}`,
            cornerRadius: 4,
            fills: [paint(0.25, 0.48, 0.92)]
          })
      }
    }
    requestRender()
  }, count)
}
