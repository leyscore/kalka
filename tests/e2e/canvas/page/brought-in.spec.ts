import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { openEditor } from '#tests/helpers/open-editor'

const SITE = `<!doctype html>
<html><head><title>Bakery</title><style>
  body { margin: 0; padding: 40px; background: #fdf6ec; color: #222 }
  nav { display: flex; justify-content: space-between } nav a:hover { color: red }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px }
  .card { padding: 20px; background: white; border-radius: 12px }
  @media (max-width: 700px) { .grid { grid-template-columns: 1fr } }
</style></head><body><!-- top -->
<nav><b>Bakery</b><a href="#menu">Menu</a></nav>
<h1>Bread, every <em>morning</em></h1>
<div class="grid"><div class="card">Rye</div><div class="card">Wheat</div><div class="card">Oat</div></div>
</body></html>`

function paste(page: Page, type: 'text/html' | 'text/plain', content: string) {
  return page.evaluate(
    ([type, content]) => {
      const data = new DataTransfer()
      data.setData(type, content)
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
    },
    [type, content] as const
  )
}

/** The layers right on the page, with their code. */
function artboards(page: Page) {
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    return (store?.graph.getChildren(store.state.currentPageId) ?? []).map(
      ({ id, name, type, width, responsiveSource, written }) => ({
        id,
        name,
        type,
        width,
        responsiveSource,
        code: written?.html ?? null
      })
    )
  })
}

const inArtboard = (page: Page, id: string, selector: string) =>
  page.frameLocator(`iframe[data-kalka-artboard="${id}"]`).locator(selector)

test('a page opened from a file keeps its code, and an edit goes in it', async ({ page }) => {
  const canvas = await openEditor(page)
  await page.evaluate(async (html) => {
    const file = new File([html], 'bakery.html', { type: 'text/html' })
    await window.kalka?.getStore?.().openDOMFile(file)
  }, SITE)
  await canvas.waitForRender()
  const [artboard] = await artboards(page)
  expect(artboard).toMatchObject({ type: 'FRAME', width: 1440, code: SITE })
  await expect(inArtboard(page, artboard.id, 'h1 em')).toHaveText('morning')

  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const card = [...(store?.graph.getAllNodes() ?? [])].find((node) => node.text === 'Wheat')
    if (card) store?.updateNodeWithUndo(card.id, { text: 'Spelt' }, 'Edit')
  })
  expect((await artboards(page))[0].code).toBe(SITE.replace('Wheat', 'Spelt'))
})

test('pages pasted one after the other keep their code, beside each other', async ({ page }) => {
  const canvas = await openEditor(page)
  for (const count of [1, 2]) {
    await paste(page, 'text/plain', SITE)
    await expect.poll(async () => (await artboards(page)).length).toBe(count)
    await canvas.waitForRender()
  }
  const pasted = await artboards(page)
  expect(pasted.map(({ code }) => code)).toEqual([SITE, SITE])
  await expect(inArtboard(page, pasted[0].id, '.card')).toHaveCount(3)
})

test('HTML pasted in a page goes in its code as it is, in one step', async ({ page }) => {
  const canvas = await openEditor(page)
  const main = '<main style="display:flex;flex-direction:column;width:500px"><p>One</p></main>'
  const button = '<style>.cta:hover { color: red }</style><button class="cta">Order</button>'
  await paste(page, 'text/plain', main)
  await expect.poll(async () => (await artboards(page)).length).toBe(1)
  await canvas.waitForRender()
  await paste(
    page,
    'text/html',
    `<meta charset="utf-8"><html><body><!--StartFragment-->${button}<!--EndFragment--></body></html>`
  )
  const code = async () => (await artboards(page))[0].code
  await expect.poll(code).toContain(button)
  await canvas.waitForRender()
  const [{ id }] = await artboards(page)
  await expect(inArtboard(page, id, 'p + style + button')).toHaveText('Order')

  await page.evaluate(() => window.kalka?.getStore?.().undo.undo())
  expect(await code()).toBe(main)
})

test('words copied elsewhere paste as texts', async ({ page }) => {
  await openEditor(page)
  await paste(page, 'text/html', '<meta charset="utf-8"><p>First words</p><p>Second words</p>')
  await expect.poll(async () => (await artboards(page)).length).toBe(2)
  for (const layer of await artboards(page))
    expect(layer).toMatchObject({ type: 'TEXT', code: null })
})

test('a page copied at two widths keeps the code of each', async ({ page }) => {
  const canvas = await openEditor(page)
  const copy = (direction: string, more: string, menu: string) =>
    `<section class="hero" style="display:flex;flex-direction:${direction};padding:16px"><h2 class="title">Title</h2><a class="more" style="display:${more}">More</a>${menu}</section>`
  const wide = copy('row', 'block', '')
  const narrow = copy('column', 'none', '<i class="menu" style="display:block;height:20px"></i>')
  await paste(
    page,
    'text/html',
    `${wide}<template data-kalka-breakpoint="390" data-kalka-name="Phone">${narrow}</template>`
  )
  await expect.poll(async () => (await artboards(page)).length).toBe(2)
  await canvas.waitForRender()
  const [primary, phone] = await artboards(page)
  expect(primary.code).toContain('flex-direction:row')
  expect(phone).toMatchObject({ width: 390, responsiveSource: primary.id, code: narrow })
  await expect(inArtboard(page, phone.id, '.menu')).toBeVisible()
  await expect(inArtboard(page, phone.id, '.more')).toBeHidden()
})

test('a page put in another one is part of its code', async ({ page }) => {
  const canvas = await openEditor(page)
  for (const count of [1, 2]) {
    await page.evaluate(() => window.kalka?.getStore?.().clearSelection())
    await paste(
      page,
      'text/plain',
      `<div style="width:${600 / count}px;padding:9px"><p>Page ${count}</p></div>`
    )
    await expect.poll(async () => (await artboards(page)).length).toBe(count)
    await canvas.waitForRender()
  }
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const [outer, inner] = store?.graph.getChildren(store.state.currentPageId) ?? []
    store?.reparentNodes([inner.id], outer.id)
  })
  await canvas.waitForRender()
  const [outer, ...others] = await artboards(page)
  expect(others).toEqual([])
  expect(outer.code).toContain('Page 2')
  await expect(inArtboard(page, outer.id, 'text=Page 2')).toBeVisible()
})
