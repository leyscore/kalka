import { expect, test } from '@playwright/test'
import { range } from 'es-toolkit'

import { useEditor } from '#tests/helpers/editor/session'
import { addPages, currentPageName, visitPage } from '#tests/helpers/pages'

const editor = useEditor('/')

const palette = () => editor.page.getByRole('dialog', { name: 'Command palette' })
const search = () => palette().getByRole('searchbox', { name: 'Search commands' })
const entry = (name: string | RegExp) => palette().getByRole('option', { name })

/** Opens the palette, which takes the keyboard, and types in it. */
async function openPalette(words = '') {
  await editor.press('Mod+k')
  await expect(search()).toBeFocused()
  if (words) await search().fill(words)
}

test('the palette opens on its search, narrows its commands and closes', async () => {
  await openPalette()
  await expect(entry(/^New/).first()).toBeVisible()

  await search().fill('zoom')
  await expect(entry(/Zoom to fit/)).toBeVisible()
  await expect(entry(/^New/)).toHaveCount(0)

  await editor.press('Escape')
  await expect(palette()).toBeHidden()
})

test('the palette shrinks to its results and keeps its search in place', async () => {
  await openPalette()
  // It grows a little as it opens.
  await palette().evaluate((dialog) =>
    Promise.all(dialog.getAnimations().map(({ finished }) => finished))
  )
  const full = await palette().boundingBox()
  await search().fill('pixel grid')
  await expect(entry(/Snap to/)).toBeVisible()

  const narrowed = await palette().boundingBox()
  expect(narrowed?.y).toBe(full?.y)
  expect(narrowed?.height).toBeLessThan((full?.height ?? 0) / 2)
  await editor.press('Escape')
})

test('exports are named after what they export', async () => {
  await openPalette('export')
  for (const format of ['PNG', 'SVG'])
    await expect(entry(`Export selection as ${format}`)).toBeVisible()
})

test('the palette lists recent pages and finds the others by name', async () => {
  await addPages(editor.page, ['Alpha', 'Beta', 'Gamma'])
  await visitPage(editor.page, 'Alpha')
  await visitPage(editor.page, 'Beta')

  await openPalette()
  await expect(entry('Alpha Recent')).toBeVisible()
  await expect(entry('Page 1 Recent')).toBeVisible()
  // Neither the open page nor one never opened.
  await expect(entry(/^(Beta|Gamma)/)).toHaveCount(0)

  await search().fill('gamma')
  await entry('Gamma').click()
  await expect(palette()).toBeHidden()
  await expect.poll(() => currentPageName(editor.page)).toBe('Gamma')
})

test('Go to page lists the pages, marks the open one and leads to another', async () => {
  await addPages(editor.page, ['Delta', 'Epsilon'])

  await openPalette()
  await entry('Go to page…').click()
  await expect(entry('Page 1 Current page')).toBeDisabled()

  await palette().getByRole('button', { name: 'Back' }).click()
  await entry('Go to page…').click()
  await entry('Epsilon').click()
  await expect(palette()).toBeHidden()
  await expect.poll(() => currentPageName(editor.page)).toBe('Epsilon')
})

test('Go to page lists every page, more than a search finds', async () => {
  const chapters = range(1, 15).map((n) => `Chapter ${n}`)
  await addPages(editor.page, chapters)

  await openPalette()
  await entry('Go to page…').click()
  await expect(entry(/^Chapter \d+/)).toHaveCount(chapters.length)
})
