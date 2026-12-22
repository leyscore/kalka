import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/')

test('populates a real lazy FIG page in the retained parse worker', async () => {
  test.setTimeout(120_000)
  const seen = await editor.page.evaluateHandle(() => {
    const steps: string[] = []
    window.addEventListener('kalka:fig-population-worker', (event) => {
      if (event instanceof CustomEvent) steps.push(event.detail.event)
    })
    return steps
  })
  const steps = () => seen.jsonValue()
  const populated = async () => (await steps()).filter((step) => step === 'populate').length

  await editor.page.evaluate(() => window.kalka?.openFile?.('/tests/fixtures/material3.fig'))
  await editor.canvas.waitForRender()
  await expect.poll(steps).toContain('registered')

  // The last page of the file has not been read yet: opening it sends the worker back to work.
  const before = await populated()
  const last = await editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const page = store?.graph.getPages(true).at(-1)
    if (!store || !page) throw new Error('The file has no page')
    void store.switchPage(page.id)
    return page.id
  })
  await expect.poll(populated, { timeout: 45_000 }).toBeGreaterThan(before)
  await expect
    .poll(() => editor.page.evaluate(() => window.kalka?.getStore?.()?.state.currentPageId))
    .toBe(last)
  await expect.poll(async () => (await editor.layers()).length).toBeGreaterThan(0)

  // Closing the document ends its worker.
  await editor.page.evaluate(() => window.kalka?.getStore?.()?.dispose())
  await expect.poll(async () => (await steps()).at(-1)).toBe('terminated')
})
