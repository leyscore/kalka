import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { writePage } from '#tests/helpers/written-html'

const inPage = (page: Page, selector: string) =>
  page.frameLocator('iframe[data-kalka-artboard]').locator(selector)

/** Changes the layer an element of the page stands for, as the properties panel does. */
async function edit(page: Page, selector: string, change: { grow?: number; opacity?: number }) {
  const id = await inPage(page, selector).getAttribute('data-kalka-id')
  await page.evaluate(
    ([id, { grow, opacity }]) => {
      const store = window.kalka?.getStore?.()
      const layer = id ? store?.graph.getNode(id) : undefined
      if (!store || !layer) throw new Error('No layer')
      store.updateNodeWithUndo(
        layer.id,
        {
          ...(grow !== undefined && { width: layer.width + grow }),
          ...(opacity !== undefined && { opacity })
        },
        'Edit'
      )
    },
    [id, change] as const
  )
}

function code(page: Page) {
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    return store && [...store.graph.getAllNodes()].find((node) => node.written)?.written?.html
  })
}

/** Starts typing in the text layer that says `text`; false when it is not one to type in. */
function startTyping(page: Page, text: string) {
  return page.evaluate((text) => {
    const store = window.kalka?.getStore?.()
    const layer = store && [...store.graph.getAllNodes()].find((node) => node.text === text)
    if (!store || !layer) throw new Error(`No text says ${text}`)
    store.select([layer.id])
    store.startTextEditing(layer.id)
    return store.state.editingTextId !== null
  }, text)
}

test('words typed in the items of a list go into the page, and its bullets are its own', async ({
  page
}) => {
  await writePage(
    page,
    `<style>.plain { list-style: none } .plain li::before { content: "-"; margin-right: 8px }</style>
     <main style="width:400px"><ul><li>Rye</li></ul><ul class="plain"><li>Oat</li></ul></main>`
  )
  expect(await startTyping(page, '•')).toBe(false)
  expect(await startTyping(page, '-')).toBe(false)
  for (const [was, now] of [
    ['Rye', 'Spelt'],
    ['Oat', 'Barley']
  ]) {
    expect(await startTyping(page, was)).toBe(true)
    await expect(inPage(page, '.ProseMirror')).toBeFocused()
    await page.keyboard.type(now)
    await page.keyboard.press('Escape')
    await expect.poll(() => code(page)).toContain(`<li>${now}</li>`)
    await expect(inPage(page, 'li').filter({ hasText: now })).toBeVisible()
  }
})

test('an edit shows whatever the rules of the page say of the element', async ({ page }) => {
  await writePage(
    page,
    `<style>
      .loud { width: 200px !important; opacity: .9 !important }
      .around { container-type: inline-size }
      @container (min-width: 300px) { .inside { opacity: .8 } }
      .tall { height: 80px; padding: 20px }
    </style>
    <main style="width:400px"><p class="loud">Loud</p>
      <div class="around"><p class="inside">Inside</p></div>
      <p>Go <a style="padding:4px;background:#eee">there</a></p>
      <div class="tall">Tall</div></main>`
  )
  await edit(page, '.loud', { grow: 40, opacity: 0.5 })
  await expect(inPage(page, '.loud')).toHaveCSS('width', '240px')
  await expect(inPage(page, '.loud')).toHaveCSS('opacity', '0.5')
  await edit(page, '.inside', { opacity: 0.5 })
  await expect(inPage(page, '.inside')).toHaveCSS('opacity', '0.5')
  expect(await code(page)).toContain('.inside { opacity: .8 }')
  await edit(page, '.tall', { grow: 20 })
  await expect(inPage(page, '.tall')).toHaveCSS('width', '420px')
  await expect(inPage(page, '.tall')).toHaveCSS('height', '120px')
})

test('a link in no line of text of its own takes the width it is given', async ({ page }) => {
  await writePage(
    page,
    '<main style="width:400px"><a style="padding:8px;background:#eee">Go</a></main>'
  )
  await edit(page, 'a', { grow: 60 })
  await expect(inPage(page, 'a')).toHaveCSS('display', 'inline-block')
  expect((await inPage(page, 'a').boundingBox())?.width).toBeGreaterThan(75)
})

test('what a page embeds keeps its room and loads nothing', async ({ page }) => {
  await writePage(
    page,
    `<main style="width:400px"><iframe id="map" src="https://example.com/map" width="320" height="180"
      style="display:block;border:0"></iframe><canvas id="chart" width="200" height="100"
      style="display:block"></canvas><p style="margin:0">After</p></main>`
  )
  await expect(inPage(page, '#map')).toHaveCSS('height', '180px')
  await expect(inPage(page, '#map')).not.toHaveAttribute('src')
  await expect(inPage(page, '#chart')).toHaveCSS('height', '100px')
  expect(await code(page)).toContain('src="https://example.com/map"')
  await edit(page, '#map', { opacity: 0.5 })
  await expect(inPage(page, '#map')).toHaveCSS('opacity', '0.5')
})

test('a shadow root is drawn, and typing beside it keeps its code', async ({ page }) => {
  const shadow =
    '<template shadowrootmode="open"><style>p { height: 40px; margin: 0 }</style><p>In</p><slot></slot></template>'
  await writePage(page, `<main style="width:400px"><div class="host">${shadow}Light</div></main>`)
  await expect(inPage(page, '.host p')).toHaveCSS('height', '40px')
  await startTyping(page, 'Light')
  await expect(inPage(page, '.ProseMirror')).toBeFocused()
  await page.keyboard.type('Dark')
  await page.keyboard.press('Escape')
  await expect.poll(() => code(page)).toContain(`${shadow}Dark</div>`)
  await expect(inPage(page, '.host p')).toHaveCSS('height', '40px')
})

test('an element written alone grows with its words, on one line', async ({ page }) => {
  await writePage(page, '<button style="padding:12px 20px;font:600 16px Inter">Buy</button>')
  const size = () =>
    page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      const layer = store && [...store.graph.getAllNodes()].find((node) => node.written)
      return layer ? { width: layer.width, height: layer.height } : null
    })
  const before = await size()
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const text = store && [...store.graph.getAllNodes()].find((node) => node.text === 'Buy')
    if (text) store.updateNodeWithUndo(text.id, { text: 'Buy it now with free delivery' }, 'Edit')
  })
  await expect.poll(async () => (await size())?.width).toBeGreaterThan((before?.width ?? 0) + 100)
  expect((await size())?.height).toBe(before?.height)
})

for (const [what, html] of [
  ['one element', '<main><h1>Bread</h1><p>Open daily</p></main>'],
  ['several', '<h1>Bread</h1><p>Open daily</p>']
])
  test(`a page of ${what} that starts with a heading shows to its end`, async ({ page }) => {
    await writePage(page, html)
    const shown = await page.evaluate(() => {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
      const last = frame?.contentDocument?.querySelector('p')?.getBoundingClientRect()
      const first = frame?.contentDocument?.querySelector('h1')?.getBoundingClientRect()
      return { top: first?.top ?? 0, bottom: last?.bottom ?? 0, height: frame?.clientHeight ?? 0 }
    })
    // The margin above the heading is in the page, and so are the last words.
    expect(shown.top).toBeGreaterThan(10)
    expect(shown.bottom).toBeLessThanOrEqual(shown.height)
  })

test('a page is drawn as in light on a machine that is dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await writePage(
    page,
    `<style>:root { color-scheme: light dark } p { color: light-dark(#010203, white) }
    @media (prefers-color-scheme: dark) { h1 { color: white } }</style>
    <main><h1>Bread</h1><p>Open daily</p></main>`
  )
  const colors = await page.evaluate(() => {
    const doc = document.querySelector<HTMLIFrameElement>(
      'iframe[data-kalka-artboard]'
    )?.contentDocument
    return ['h1', 'p'].map((tag) => {
      const element = doc?.querySelector(tag)
      return element && doc?.defaultView?.getComputedStyle(element).color
    })
  })
  expect(colors).toEqual(['rgb(0, 0, 0)', 'rgb(1, 2, 3)'])
})
