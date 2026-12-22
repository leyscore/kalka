import { readFile } from 'node:fs/promises'

import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { mockFontsource } from '#tests/helpers/fonts/fontsource'
import { testPath } from '#tests/helpers/paths'

const FAMILY = 'Kalka Fixture Sans'

async function openEditor(page: Page, families: readonly string[] = [FAMILY]) {
  const data = await readFile(testPath('fixtures/fonts/InterVariable-Latin.ttf'))
  await mockFontsource(
    page,
    families.map((family) => ({ family, subset: 'latin', data }))
  )
  await page.goto('/?test&no-rulers')
  await new CanvasHelper(page).waitForInit()
}

async function pasteHTML(page: Page, html: string) {
  await page.evaluate((content) => {
    const data = new DataTransfer()
    data.setData('text/html', content)
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  }, html)
}

function documentFonts(page: Page) {
  return page.evaluate(() => [...(window.kalka?.getStore?.().graph.fonts.keys() ?? [])])
}

test('a pasted design offers to keep the free fonts it names, and adds them in one click', async ({
  page
}) => {
  await openEditor(page)
  await pasteHTML(
    page,
    `<section style="padding:24px"><h1 style="font-family:'${FAMILY}';font-weight:700">Spring collection</h1></section>`
  )

  const prompt = page.getByRole('region', { name: '1 font isn’t saved with this document' })
  await expect(prompt).toBeVisible()
  await expect(prompt.getByText(FAMILY)).toBeVisible()
  await prompt.getByRole('button', { name: 'Add font' }).click()

  await expect(prompt).toBeHidden()
  await expect.poll(() => documentFonts(page)).toEqual([FAMILY])
})

test('a design with dozens of missing fonts keeps its prompt on screen and closable', async ({
  page
}) => {
  const families = Array.from({ length: 83 }, (_, index) => `Kalka Fixture ${index + 1}`)
  await page.setViewportSize({ width: 1280, height: 600 })
  await openEditor(page, families)
  const texts = families.map((family) => `<p style="font-family:'${family}'">Shop</p>`).join('')
  await pasteHTML(page, `<section style="padding:24px">${texts}</section>`)

  const prompt = page.getByRole('region', { name: '83 fonts aren’t saved with this document' })
  await expect(prompt).toBeVisible()
  await prompt.getByRole('button', { name: 'Show fonts' }).click()
  await prompt.getByText('Kalka Fixture 83', { exact: true }).scrollIntoViewIfNeeded()
  await expect(prompt.getByText('Kalka Fixture 83', { exact: true })).toBeInViewport()

  await expect(prompt.getByRole('button', { name: 'Add fonts' })).toBeInViewport({ ratio: 1 })
  await prompt.getByRole('button', { name: 'Not now' }).click()
  await expect(prompt).toBeHidden()

  // The full-screen canvas mounts the notices anew: put away, the prompt stays away.
  await page.keyboard.press('ControlOrMeta+Shift+Backslash')
  await expect(page.getByTestId('editor-islands')).toBeVisible()
  await expect(page.getByTestId('font-status-banner').or(prompt)).toBeHidden()
})

test('a font the free catalogue lacks can be replaced from the font issues', async ({ page }) => {
  await openEditor(page)
  const canvasTop = async () => (await page.getByTestId('canvas-area').boundingBox())?.y
  const before = await canvasTop()
  await pasteHTML(
    page,
    `<p style="font-family:'Nowhere Grotesk';font-size:24px">Missing on every computer</p>`
  )

  const issues = page.getByTestId('font-status-banner')
  await expect(issues).toBeVisible()
  // The notice floats over the canvas: the canvas stays where it was.
  expect(await canvasTop()).toBe(before)
  await issues.getByRole('button', { name: 'Show font issues' }).click()
  await expect(page.getByRole('region', { name: /saved with this document/ })).toBeHidden()

  // The replacement takes a family, then a style of it.
  await issues.getByRole('button', { name: 'Replace Nowhere Grotesk Regular with' }).click()
  await page.getByRole('combobox', { name: 'Search fonts…' }).fill('Inter')
  await page.getByTestId('font-picker-item').filter({ hasText: 'Inter' }).first().click()
  await issues.getByRole('combobox', { name: 'Style of Inter' }).click()
  await page.getByRole('option', { name: 'Bold', exact: true }).click()
  await issues.getByRole('button', { name: 'Replace', exact: true }).click()
  await expect
    .poll(() =>
      page.evaluate(() => {
        const store = window.kalka?.getStore?.()
        const text = [...(store?.graph.nodes.values() ?? [])].find((node) => node.type === 'TEXT')
        return text ? [text.fontFamily, text.fontWeight] : null
      })
    )
    .toEqual(['Inter', 700])
})

test('Add font in the font picker searches the free catalogue and keeps the family', async ({
  page
}) => {
  await openEditor(page)
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const id = store.createShape('TEXT', 120, 120, 240, 40)
    store.updateNode(id, { text: 'Spring collection' })
    store.select([id])
  })

  await page.getByTestId('font-picker-trigger').click()
  await page.getByRole('button', { name: 'Add font…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a font' })
  await dialog.getByRole('searchbox', { name: 'Search free fonts' }).fill('fixture')
  // The preview is set in the selected text.
  await expect(dialog.getByText('Spring collection')).toBeVisible()
  await dialog.getByRole('button', { name: `Add: ${FAMILY}` }).click()

  await expect(dialog.getByRole('button', { name: `Added: ${FAMILY}` })).toBeVisible()
  await expect.poll(() => documentFonts(page)).toEqual([FAMILY])
  await expect(page.getByTestId('font-picker-trigger')).toContainText(FAMILY)
})
