import { expect, test, type Page } from '@playwright/test'

import { answerOpenDialog, answerSaveDialog, savedFile } from '#tests/helpers/editor/files'
import { writePage } from '#tests/helpers/written-html'

// Each story reloads the app, so it opens a browser context and storage of its own.

const LANDING = `<style>.card { rotate: 4deg } .card:hover { color: red }</style>
<main style="padding: 40px"><!-- kept --><section class="card" style="display: grid; gap: 8px">
<h2>Oat</h2><p>Open <b>daily</b></p></section></main>`
const PRICING = '<main style="padding: 24px"><p class="price">12 a month</p></main>'

/** The code of every page written as HTML that was read so far, and what its layers stand for. */
const keptCode = (page: Page) =>
  page.evaluate(() => {
    const graph = window.kalka?.getStore?.().graph
    const artboards = [...(graph?.getAllNodes() ?? [])].filter(({ written }) => written)
    return artboards.map(({ id, written }) => ({
      html: written?.html,
      elements: graph?.flattenTree(id).map(({ node }) => [node.name, node.writtenElement])
    }))
  })

const drawnHeading = (page: Page) =>
  page.frameLocator('iframe[data-kalka-artboard]').first().locator('.card h2')

/** Opens the editor with the page, and gives what has to be the same once it is back. */
async function writeLanding(page: Page) {
  const canvas = await writePage(page, LANDING)
  const written = await keptCode(page)
  expect(written).toHaveLength(1)
  expect(written[0].html).toContain('<!-- kept -->')
  return { canvas, written }
}

async function reloadAnyway(page: Page) {
  page.once('dialog', (dialog) => void dialog.accept())
  await page.reload()
}

const keepRecoveryCopy = (page: Page) =>
  page.evaluate(() => window.kalka?.getStore?.().persistRecoveryNow())

test('a draft recovered after a reload has the code of its page', async ({ page }) => {
  const { written } = await writeLanding(page)
  await keepRecoveryCopy(page)
  await reloadAnyway(page)
  const dialog = page.getByRole('alertdialog', { name: 'Recover unsaved work' })
  await dialog.getByRole('button', { name: 'Restore' }).click()
  await expect.poll(() => keptCode(page)).toEqual(written)
  await expect(drawnHeading(page)).toHaveText('Oat')
})

test('a duplicated draft has the code of its page', async ({ page }) => {
  const { written } = await writeLanding(page)
  await keepRecoveryCopy(page)
  await page.keyboard.press('ControlOrMeta+t')
  const drafts = page.getByTestId('home-draft')
  await drafts.getByRole('button', { name: /^Actions for / }).click()
  await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click()
  await drafts.filter({ hasText: 'Untitled copy' }).locator('[data-slot="trigger"]').click()
  await expect(page.getByTestId('tabbar-tab')).toHaveCount(2)
  await expect.poll(() => keptCode(page)).toEqual(written)
})

test('a tab moved to another window has the code of its page', async ({ page }) => {
  const { written } = await writeLanding(page)
  // The desktop app hands the move to the other window; here the same one takes it back.
  await page.evaluate(async () => {
    const moves: unknown[] = []
    const call = async (command: string, sent: { move: unknown }) =>
      command === 'command.move_tab_to_window' ? void moves.push(sent.move) : moves
    Object.assign(window, { __TAURI_INTERNALS__: {}, kalkaNative: { call } })
    const [windows, tabs] = ['/src/app/shell/editor-windows/move.ts', '/src/app/tabs/index.ts']
    const { moveTabToWindow, takeMovedTabs } = await import(windows)
    const { getActiveTabId } = await import(tabs)
    const isMoved = await moveTabToWindow(getActiveTabId(), null)
    if (!isMoved) throw new Error('The tab did not move')
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__')
    await takeMovedTabs()
  })
  await expect.poll(() => keptCode(page)).toEqual(written)
})

test('a .fig saved and opened again has the code of the pages, each as it is read', async ({
  page
}) => {
  const { canvas } = await writeLanding(page)
  await page.evaluate(async (html) => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('No open document')
    const [first] = store.graph.getPages()
    store.switchPage(store.addPage('Pricing'))
    await window.kalka?.test?.automation?.('tool', { name: 'write_html', args: { html } })
    store.switchPage(first.id)
  }, PRICING)
  await canvas.waitForRender()
  const written = await keptCode(page)
  expect(written).toHaveLength(2)

  await answerSaveDialog(page, 'site.fig')
  await page.keyboard.press('ControlOrMeta+Shift+s')
  await expect.poll(async () => (await savedFile(page, 'site.fig')).size).toBeGreaterThan(0)
  await reloadAnyway(page)
  await canvas.waitForInit()
  await answerOpenDialog(page, 'site.fig')
  await page.keyboard.press('ControlOrMeta+o')

  await expect(drawnHeading(page)).toHaveText('Oat')
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const pricing = store?.graph.getPages().find(({ name }) => name === 'Pricing')
    if (pricing) store?.switchPage(pricing.id)
  })
  await expect.poll(() => keptCode(page)).toEqual(written)
})
