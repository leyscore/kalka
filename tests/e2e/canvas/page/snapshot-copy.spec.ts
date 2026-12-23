import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { openEditor } from '#tests/helpers/open-editor'

const PAGE = `<style>
  * { margin: 0; box-sizing: border-box }
  p { font-size: 40px; letter-spacing: 4px }
  main .card { background: red; padding: 60px }
  @media (min-width: 1px) { h3 { text-transform: uppercase } }
  svg { width: 90px }
</style><main style="display:flex;flex-direction:column;width:900px"><p>One</p></main>`

/** As Kalka Snapshot writes it: only what differs from what a browser does by itself. */
const COPY = `<section class="card" data-kalka-source="https://example.com/" style="display:block;box-sizing:border-box;width:400px;margin:0;padding-left:24px;font-size:16px;letter-spacing:normal;text-transform:none;color:black"><h3 style="display:block">Rye</h3><p style="display:block">Dark</p><svg width="20" height="20" style="display:block"><circle cx="10" cy="10" r="5"></circle></svg></section>`

function paste(page: Page, html: string) {
  return page.evaluate((html) => {
    const data = new DataTransfer()
    data.setData('text/html', html)
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  }, html)
}

test('a Kalka Snapshot copy pasted in a page looks as it did on its site', async ({ page }) => {
  const canvas = await openEditor(page)
  await paste(page, PAGE)
  const frame = page.frameLocator('iframe[data-kalka-artboard]')
  await expect(frame.locator('main')).toBeVisible()
  await canvas.waitForRender()
  await paste(page, COPY)

  const card = frame.locator('section')
  await expect(card).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(card).toHaveCSS('padding', '0px 0px 0px 24px')
  await expect(card.locator('p')).toHaveCSS('font-size', '16px')
  await expect(card.locator('p')).toHaveCSS('letter-spacing', 'normal')
  await expect(card.locator('p')).toHaveCSS('margin', '16px 0px')
  await expect(card.locator('h3')).toHaveCSS('text-transform', 'none')
  await expect(card.locator('svg')).toHaveCSS('width', '20px')
  await expect(frame.locator('main > p')).toHaveCSS('font-size', '40px')
  await expect(page.getByRole('treeitem', { name: 'card' })).toBeVisible()
})

/** As Kalka Snapshot writes it with the site's own CSS, and the copy for a page beside it. */
const SITE_COPY = `<style>.card { padding: 1rem }
.card a:hover { color: blue }
@media (max-width: 500px) { .card { padding: 0 } }</style>
<section class="card" data-kalka-source="https://example.com/" data-kalka-width="1300" style="box-sizing:border-box;width:1300px;margin:0"><a href="#">Go</a></section>
<template data-kalka-in-page>${COPY}</template>`

test('a copy with the CSS of its site keeps its hovers and its width', async ({ page }) => {
  const canvas = await openEditor(page)
  await paste(page, SITE_COPY)
  const frame = page.frameLocator('iframe[data-kalka-artboard]')
  await expect(frame.locator('.card')).toHaveCSS('padding', '16px')
  await expect(frame.locator('.card')).toHaveCSS('width', '1300px')
  await canvas.waitForRender()
  const code = await page.evaluate(() => {
    const { graph } = window.kalka?.getStore?.() ?? {}
    return [...(graph?.getAllNodes() ?? [])]
      .flatMap(({ written }) => written?.html ?? [])
      .join('\n')
  })
  expect(code).toContain('.card a:hover')
  expect(code).not.toContain('<template')
})

test('a copy with the CSS of its site leaves the page it goes in as it was', async ({ page }) => {
  const canvas = await openEditor(page)
  await paste(page, PAGE)
  const frame = page.frameLocator('iframe[data-kalka-artboard]')
  await expect(frame.locator('main')).toBeVisible()
  await canvas.waitForRender()
  await paste(page, SITE_COPY)
  await expect(frame.locator('main section p')).toHaveCSS('font-size', '16px')
  await expect(frame.locator('main > p')).toHaveCSS('font-size', '40px')
  await expect(frame.getByText('Go')).toHaveCount(0)
})

/** As Kalka Snapshot writes the whole page of a site. */
const WHOLE_PAGE = `<!doctype html>
<html>
<head>
<style>body { margin: 0; background: rgb(1, 2, 3) } header a:hover { color: blue }
header { width: 100vw } @media (max-width: 1250px) { header { padding: 7px } }</style>
</head>
<body class="home" data-kalka-source="https://example.com/" data-kalka-width="1200" style="line-height: normal"><header><a href="#">Top</a></header><main>One</main></body>
</html>`

test('a copy of a whole page is an artboard as wide as its window was', async ({ page }) => {
  const canvas = await openEditor(page)
  await paste(page, WHOLE_PAGE)
  const frame = page.frameLocator('iframe[data-kalka-artboard]')
  await expect(frame.getByText('Top')).toBeVisible()
  await canvas.waitForRender()
  await expect(frame.locator('header')).toHaveCSS('width', '1200px')
  await expect(frame.locator('header')).toHaveCSS('padding', '7px')
  const pages = await page.evaluate(() => {
    const { graph } = window.kalka?.getStore?.() ?? {}
    return [...(graph?.getAllNodes() ?? [])]
      .filter(({ written }) => written)
      .map(({ width, written }) => ({ width, hovers: written?.html.includes('a:hover') }))
  })
  expect(pages).toEqual([{ width: 1200, hovers: true }])
})
