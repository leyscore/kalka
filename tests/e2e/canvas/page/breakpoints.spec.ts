import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { writePage } from '#tests/helpers/written-html'

const design = (css: string) => `<style>
  .page { width: 1440px; min-height: 300px; padding: 40px; background: #eee }
  .cards { display: grid; grid-template-columns: 1fr 1fr; gap: 20px }
  ${css}
</style><main class="page"><h1 style="font-size: 64px">Plans</h1>
<div class="cards"><p>One</p><p>Two</p></div></main>`

const RESPONSIVE = design(`@media (max-width: 640px) {
  .page { padding: 16px } h1 { font-size: 36px !important } .cards { grid-template-columns: 1fr }
}`)

/** Adds a phone version of the first artboard and says how each of the two is drawn. */
async function drawnOnPhone(page: Page) {
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const id = store?.graph.getChildren(store.state.currentPageId)[0].id
    return window.kalka?.test?.automation?.('tool', {
      name: 'add_breakpoint',
      args: { id, width: 390 }
    })
  })
  const read = () =>
    page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      const graph = store?.graph
      const phone = graph?.getChildren(store?.state.currentPageId ?? '').at(1)
      if (!graph || !phone) return null
      const drawn = (id: string) =>
        [...document.querySelectorAll<HTMLIFrameElement>('iframe')]
          .flatMap((frame) => frame.contentDocument?.querySelector(`[data-kalka-id="${id}"]`) ?? [])
          .at(0)
          ?.getBoundingClientRect()
      const layers = new Map(graph.flattenTree(phone.id).map(({ node }) => [node.text, node]))
      const [title, one, two] = ['Plans', 'One', 'Two'].map((text) => layers.get(text))
      return {
        width: phone.width,
        drawn: drawn(phone.id)?.width,
        padding: phone.paddingLeft,
        title: title?.fontSize,
        isStacked: (drawn(two?.id ?? '')?.y ?? 0) > (drawn(one?.id ?? '')?.y ?? 0)
      }
    })
  await expect.poll(async () => (await read())?.drawn).toBeGreaterThan(0)
  return read()
}

test('the phone version of a page takes the rules its code has for phones', async ({ page }) => {
  const canvas = await writePage(page, RESPONSIVE)
  expect(await drawnOnPhone(page)).toEqual({
    width: 390,
    drawn: 390,
    padding: 16,
    title: 36,
    isStacked: true
  })
  const artboards = () =>
    page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      return store?.graph.getChildren(store.state.currentPageId).length
    })
  expect(await artboards()).toBe(2)
  await canvas.undo()
  expect(await artboards()).toBe(1)
})

for (const [name, html] of [
  ['with no rules for phones', design('')],
  ['wide by its style attribute', '<div style="width: 1440px; height: 400px"><p>One</p></div>'],
  [
    'wide by its body',
    '<!doctype html><html><body style="width: 1440px"><h1>Plans</h1><p>One</p></body></html>'
  ],
  ['as wide as its window', '<h1>Plans</h1><p>One</p>']
])
  test(`the phone version of a page ${name} is as wide as a phone`, async ({ page }) => {
    await writePage(page, html)
    expect(await drawnOnPhone(page)).toMatchObject({ width: 390, drawn: 390 })
  })
