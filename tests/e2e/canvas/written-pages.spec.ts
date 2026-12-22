import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

/** Writes HTML with the setting that draws a page from its own code, and gives its artboard's id. */
async function write(page: Page, html: string) {
  // The icon list isn't what is tested, and a machine without a network can't fetch it.
  await page.route('https://api.iconify.design/**', (route) => route.fulfill({ json: {} }))
  await page.addInitScript(() => {
    if (window !== window.top) return
    // oxlint-disable-next-line kalka/no-direct-storage-access -- Seeds the page's own storage before the app loads.
    localStorage.setItem('kalka:written-html', 'true')
  })
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await page.evaluate(
    (html) => window.kalka?.test?.automation?.('tool', { name: 'write_html', args: { html } }),
    html
  )
  await canvas.waitForRender()
  return canvas
}

/**
 * How far each layer's box is from the element that draws it, in pixels, at most. A turned layer
 * keeps the box it has before it turns, so it isn't compared.
 */
function largestGap(page: Page) {
  return page.evaluate(() => {
    const graph = window.kalka?.getStore?.().graph
    const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
    const id = frame?.dataset.kalkaArtboard
    const doc = frame?.contentDocument
    if (!graph || !id || !doc) return null
    const box = (id: string) =>
      doc.querySelector(`[data-kalka-id="${id}"]`)?.getBoundingClientRect() ?? null
    const root = box(id)
    if (!root) return null
    const origin = graph.getAbsolutePosition(id)
    let gap = 0
    let compared = 0
    const turned = (id: string | null): boolean => {
      const node = id ? graph.getNode(id) : undefined
      return node ? node.rotation !== 0 || turned(node.parentId) : false
    }
    for (const { node } of graph.flattenTree(id)) {
      const drawn = box(node.id)
      if (!drawn || turned(node.id)) continue
      compared++
      const place = graph.getAbsolutePosition(node.id)
      gap = Math.max(
        gap,
        Math.abs(drawn.x - root.x - (place.x - origin.x)),
        Math.abs(drawn.y - root.y - (place.y - origin.y)),
        Math.abs(drawn.width - node.width),
        Math.abs(drawn.height - node.height)
      )
    }
    return compared > 0 ? gap : null
  })
}

/** Computed CSS in the artboard's document. */
function drawn(page: Page, selector: string, property: string, pseudo?: string) {
  return page.evaluate(
    ([selector, property, pseudo]) => {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
      const element = frame?.contentDocument?.querySelector(selector)
      const style = element && frame?.contentWindow?.getComputedStyle(element, pseudo)
      return style ? style.getPropertyValue(property) : null
    },
    [selector, property, pseudo] as const
  )
}

test('a page is drawn from the code it was written as, its layers on their elements', async ({
  page
}) => {
  const canvas = await write(
    page,
    `<style>
      :root { --ink: #14110f }
      body { margin: 0; padding: 24px; color: var(--ink); font: 16px/1.5 Arial }
      nav { display: flex; justify-content: space-between; border-top: 4px solid var(--ink) }
      nav a:hover { color: red }
      li::before { content: "x"; font-size: 9px }
      .turned { transform: rotate(5deg) }
      @media (max-width: 1200px) { h1 { font-size: 60px } }
    </style>
    <nav><b>Fournil</b><a href="/visit" data-track="go">Visit</a></nav>
    <h1>Bread that takes <em>three days</em></h1>
    <ul><li>Rye</li><li>Wheat</li></ul>
    <div class="turned"><p>Open</p></div>
    <table><tr><th>Loaf</th><td>Rye</td></tr></table>
    <script>document.body.innerHTML = ''</script>`
  )
  await expect.poll(() => drawn(page, 'body > h1', 'font-size')).toBe('60px')
  expect(await drawn(page, 'li', 'font-size', '::before')).toBe('9px')
  expect(await drawn(page, 'nav > a[data-track="go"]', 'display')).toBe('block')
  expect(await drawn(page, 'tbody > tr > td', 'display')).toBe('table-cell')
  expect(await drawn(page, 'script', 'display')).toBeNull()
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  canvas.assertNoErrors()
})

test('a page as tall as its window keeps the height of a window', async ({ page }) => {
  const canvas = await write(
    page,
    `<style>html, body { height: 100%; margin: 0 }</style>
     <header style="height:100vh;background:#eee">Hero</header><main style="height:300px">More</main>`
  )
  const height = () =>
    page.evaluate(() => {
      const graph = window.kalka?.getStore?.().graph
      const id = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')?.dataset
        .kalkaArtboard
      return id ? graph?.getNode(id)?.height : null
    })
  await expect.poll(height).toBe(1200)
  await canvas.waitForRender()
  expect(await height()).toBe(1200)
  canvas.assertNoErrors()
})

test('an edit of a layer is written into the page and drawn from it', async ({ page }) => {
  const canvas = await write(
    page,
    `<style>.card { width: 300px; padding: 20px; background: #eee } .card:hover { opacity: 1 }</style>
     <main style="width:800px"><div class="card"><p>Open</p></div><p>After</p></main>`
  )
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const edit = () =>
    page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      const card =
        store && [...store.graph.getAllNodes()].find((node) => node.htmlClasses.includes('card'))
      if (!store || !card) return
      store.select([card.id])
      store.setOpacity(0.5)
      store.updateNodeWithUndo(card.id, { width: 500 }, 'Resize')
    })
  const code = () =>
    page.evaluate(() => {
      const graph = window.kalka?.getStore?.().graph
      return graph && [...graph.getAllNodes()].find((node) => node.written)?.written?.html
    })
  const written = await code()
  await edit()
  await expect.poll(() => drawn(page, '.card', 'opacity')).toBe('0.5')
  await expect.poll(() => drawn(page, '.card', 'width')).toBe('500px')
  expect(await code()).toContain('.card:hover { opacity: 1 }')
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)

  await page.evaluate(() => {
    window.kalka?.getStore?.().undo.undo()
    window.kalka?.getStore?.().undo.undo()
  })
  expect(await code()).toBe(written)
  await expect.poll(() => drawn(page, '.card', 'opacity')).toBe('1')
  canvas.assertNoErrors()
})
