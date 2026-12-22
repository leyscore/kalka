import { expect, test, type Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

/** The computed CSS of drawn elements, by selector, from the first artboard. */
function drawn(page: Page, selector: string, property: string) {
  return page.evaluate(
    ([selector, property]) => {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
      const element = frame?.contentDocument?.querySelector(selector)
      const view = frame?.contentWindow
      return element && view ? view.getComputedStyle(element).getPropertyValue(property) : null
    },
    [selector, property] as const
  )
}

async function write(page: Page, html: string) {
  // The icon list isn't what is tested, and a machine without a network can't fetch it.
  await page.route('https://api.iconify.design/**', (route) => route.fulfill({ json: {} }))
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

test('a written page keeps the colors its :root variables and body rule give', async ({ page }) => {
  const canvas = await write(
    page,
    `<style>:root{--ink:#14110f;--paper:#f7f3ec;--accent:#d9480f}
      body{margin:0;background:var(--paper);color:var(--ink);padding:24px}
      .btn{display:inline-flex;background:var(--ink);color:var(--paper);padding:12px}
      h1{color:var(--accent)}</style>
     <header><h1>Bread</h1></header><a class="btn"><span>Reserve</span></a>`
  )
  await expect.poll(() => drawn(page, 'h1', 'color')).toBe('rgb(217, 72, 15)')
  expect(await drawn(page, '.btn', 'background-color')).toBe('rgb(20, 17, 15)')
  expect(await drawn(page, 'body > [data-kalka-id]', 'background-color')).toBe('rgb(247, 243, 236)')
  expect(await drawn(page, 'body > [data-kalka-id]', 'padding-left')).toBe('24px')
  canvas.assertNoErrors()
})

test('a screen written at a phone width takes its @media rules', async ({ page }) => {
  const canvas = await write(
    page,
    `<style>.row{display:flex;gap:8px}.row>div{flex:1;padding:8px;background:#ddffdd}
      @media (max-width:500px){.row{flex-direction:column}}</style>
     <main style="width:390px"><div class="row"><div>One</div><div>Two</div></div></main>`
  )
  await expect.poll(() => drawn(page, '.row', 'flex-direction')).toBe('column')
  canvas.assertNoErrors()
})

test('text that names no font is in the font of the canvas', async ({ page }) => {
  const canvas = await write(page, '<div><p>Hello</p></div>')
  const family = () =>
    page.evaluate(() => {
      const graph = window.kalka?.getStore?.().graph
      return graph
        ? [...graph.getAllNodes()].find((node) => node.type === 'TEXT')?.fontFamily
        : null
    })
  await expect.poll(family).toBe('Inter')
  canvas.assertNoErrors()
})
