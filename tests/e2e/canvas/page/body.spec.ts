import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { openEditor } from '#tests/helpers/open-editor'
import { writePage } from '#tests/helpers/written-html'

const CARD = `<style>
  body { position: relative; width: 800px; height: 600px; background: #20304a }
  .card { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 360px; padding: 20px; box-sizing: border-box; background: white }
</style><div class="card"><h1>Sign in</h1><p>Welcome back</p></div>`

const MARGIN = `<style>body { background: #c00; margin: 30px } h1 { margin: 0 }</style>
<main style="padding:40px"><h1>Title</h1><p>Text</p></main>`

/** The only artboard: its size, the background drawn, and its first element's place in it. */
function artboard(page: Page) {
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const [root, ...others] = store?.graph.getChildren(store.state.currentPageId) ?? []
    if (!store || !root || others.length > 0) return null
    const doc = document.querySelector<HTMLIFrameElement>(
      `iframe[data-kalka-artboard="${root.id}"]`
    )?.contentDocument
    const [child] = store.graph.getChildren(root.id)
    const drawn = doc?.querySelector(`[data-kalka-id="${child?.id}"]`)?.getBoundingClientRect()
    if (!doc || !drawn) return null
    return {
      width: root.width,
      height: Math.round(root.height),
      background: getComputedStyle(doc.body).backgroundColor,
      layer: [child.x, child.width],
      drawn: [drawn.x, drawn.width]
    }
  })
}

async function pasteCode(page: Page, html: string) {
  const canvas = await openEditor(page)
  await page.evaluate((html) => {
    const data = new DataTransfer()
    data.setData('text/plain', html)
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  }, html)
  await expect.poll(() => artboard(page)).not.toBeNull()
  await canvas.waitForRender()
  return canvas
}

/** How a page comes in, and how wide its window is then. */
const WAYS = [
  { way: 'written', bring: writePage, width: 1000 },
  { way: 'pasted', bring: pasteCode, width: 1000 },
  {
    way: 'pasted whole',
    bring: (page: Page, html: string) => pasteCode(page, `<!doctype html>${html}`),
    width: 1440
  }
]

for (const { way, bring, width } of WAYS) {
  test(`a page of one centered card keeps its body, ${way}`, async ({ page }) => {
    const canvas = await bring(page, CARD)
    await expect
      .poll(() => artboard(page))
      .toEqual({
        width: 800,
        height: 600,
        background: 'rgb(32, 48, 74)',
        layer: [400, 360],
        drawn: [220, 360]
      })
    canvas.assertNoErrors()
  })

  test(`a page whose body has a margin is as wide as its window, ${way}`, async ({ page }) => {
    const canvas = await bring(page, MARGIN)
    const expected = {
      width,
      background: 'rgb(204, 0, 0)',
      layer: [30, width - 60],
      drawn: [30, width - 60]
    }
    await expect.poll(() => artboard(page)).toMatchObject(expected)
    // Measured again, the page keeps its size.
    await page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      const title = [...(store?.graph.getAllNodes() ?? [])].find(({ text }) => text === 'Title')
      if (title) store?.updateNodeWithUndo(title.id, { text: 'Another title' }, 'Edit')
    })
    await canvas.waitForRender()
    await expect.poll(() => artboard(page)).toMatchObject(expected)
    canvas.assertNoErrors()
  })
}

test('a page keeps its body around an element its CSS moves', async ({ page }) => {
  const canvas = await writePage(
    page,
    `<style>body { margin: 0 } .moved { width: 300px; transform: translate(50%, 0) }</style>
     <div class="moved"><p>Moved</p></div>`
  )
  await expect
    .poll(() => artboard(page))
    .toMatchObject({ width: 1000, layer: [0, 300], drawn: [150, 300] })
  canvas.assertNoErrors()
})

test('a page whose rules are in cascade layers lays out as they say', async ({ page }) => {
  await pasteCode(
    page,
    `<style>@layer base { p { margin: 0 } } @layer utilities { .row { display: flex; gap: 20px } }</style>
    <main class="row"><p>One</p><p>Two</p></main>`
  )
  const row = page.frameLocator('iframe[data-kalka-artboard]').locator('main')
  await expect(row).toHaveCSS('display', 'flex')
  const layout = await page.evaluate(() => {
    const { graph, state } = window.kalka?.getStore?.() ?? {}
    return graph?.getChildren(state?.currentPageId ?? '').map(({ layoutMode }) => layoutMode)
  })
  expect(layout).toEqual(['HORIZONTAL'])
})
