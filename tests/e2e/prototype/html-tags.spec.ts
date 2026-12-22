import type { Page } from '@playwright/test'

import type { HTMLTag } from '@kalka/scene-graph'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear('/?test&no-rulers')

/** Tags the browser gives margins, padding, a border or a list marker of its own. */
const TAGS: HTMLTag[] = [
  'h1',
  'h6',
  'p',
  'blockquote',
  'figure',
  'ul',
  'dd',
  'pre',
  'fieldset',
  'button'
]

const ROW = 60

/** A screen with a text layer and a frame per tag, each row at its own place. */
async function createTaggedScreen(page: Page) {
  return page.evaluate(
    ({ tags, row }) => {
      const store = window.kalka?.getStore?.()
      if (!store) throw new Error('Kalka store not initialized')
      const graph = store.graph
      const fill = (r: number, g: number, b: number) => [
        { type: 'SOLID' as const, color: { r, g, b, a: 1 }, opacity: 1, visible: true }
      ]
      const screen = graph.createNode('FRAME', store.state.currentPageId, {
        name: 'Screen',
        x: 0,
        y: 0,
        width: 400,
        height: tags.length * row,
        fills: fill(1, 1, 1)
      })
      tags.forEach((tag, index) => {
        graph.createNode('TEXT', screen.id, {
          name: `${tag} text`,
          text: tag,
          fontSize: 40,
          x: 20,
          y: index * row,
          width: 180,
          height: 48,
          htmlTag: tag
        })
        const box = graph.createNode('FRAME', screen.id, {
          name: `${tag} frame`,
          x: 220,
          y: index * row,
          width: 160,
          height: 48,
          fills: fill(0.9, 0.9, 1),
          htmlTag: tag
        })
        graph.createNode('RECTANGLE', box.id, {
          name: 'Dot',
          x: 8,
          y: 8,
          width: 16,
          height: 16,
          fills: fill(0.2, 0.3, 1)
        })
      })
      // With a flow on the page, previewing opens the presenter.
      store.setReactions(screen.id, [
        { trigger: { type: 'ON_CLICK', delay: 0, keyCodes: [] }, actions: [{ type: 'BACK' }] }
      ])
      store.select([screen.id])
      store.zoomToFit()
      return screen.id
    },
    { tags: TAGS, row: ROW }
  )
}

test('layers written as headings, paragraphs and lists present where the design has them', async () => {
  const { page } = editor
  const screenId = await createTaggedScreen(page)
  await page.getByTestId('canvas-element').focus()
  await page.keyboard.press('ControlOrMeta+Alt+Enter')
  const frame = page.locator(`[data-present-frame="${screenId}"]`)
  await expect(frame).toBeVisible()

  const placed = await frame.evaluate((host) => {
    const layers = [...(host.shadowRoot?.querySelectorAll<HTMLElement>('[data-layer]') ?? [])]
    const root = layers[0].getBoundingClientRect()
    const scale = root.width / 400
    return layers.slice(1).map((layer) => {
      const box = layer.getBoundingClientRect()
      return {
        layer: layer.dataset.layer,
        x: Math.round((box.x - root.x) / scale),
        y: Math.round((box.y - root.y) / scale)
      }
    })
  })
  expect(placed).toEqual(
    TAGS.flatMap((tag, index) => [
      { layer: `${tag} text`, x: 20, y: index * ROW },
      { layer: `${tag} frame`, x: 220, y: index * ROW },
      { layer: `${tag} frame/Dot`, x: 228, y: index * ROW + 8 }
    ])
  )
})
