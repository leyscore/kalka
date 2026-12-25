import type { Locator, Page } from '@playwright/test'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { boxOf } from '#tests/helpers/editor/session'

const editor = useEditorSetupWithClear('/?test&no-rulers')

/** A banner of 400 by 200 with a card in it, which is selected. */
function createBanner(page: Page) {
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const fill = (r: number, g: number, b: number) => [
      { type: 'SOLID' as const, color: { r, g, b, a: 1 }, opacity: 1, visible: true }
    ]
    const banner = store.graph.createNode('FRAME', store.state.currentPageId, {
      name: 'Banner',
      width: 400,
      height: 200,
      fills: fill(0, 0, 0)
    })
    const card = store.graph.createNode('FRAME', banner.id, {
      name: 'Card',
      x: 40,
      y: 40,
      width: 120,
      height: 120,
      fills: fill(1, 0, 0)
    })
    store.select([card.id])
    store.zoomToFit()
    return card.id
  })
}

function layer(page: Page, id: string) {
  return page.evaluate((nodeId) => {
    const node = window.kalka?.getStore?.().graph.getNode(nodeId)
    return node && { x: node.x, width: node.width, animation: node.style.animation ?? '' }
  }, id)
}

async function openTimeline(page: Page): Promise<Locator> {
  await page.getByRole('tab', { name: 'Prototype' }).click()
  await page.getByRole('button', { name: 'Animate on a timeline' }).click()
  const timeline = page.getByRole('region', { name: 'Timeline' })
  await expect(timeline).toBeVisible()
  return timeline
}

/** Puts the playhead at a time by pressing on the ruler, which shows two seconds. */
async function goTo(page: Page, timeline: Locator, time: number) {
  const box = await boxOf(timeline.getByRole('slider', { name: 'Playhead' }))
  await page.mouse.click(box.x + (box.width * time) / 2000, box.y + box.height / 2)
}

async function setValue(field: Locator, value: string) {
  await field.click()
  const input = field.getByRole('spinbutton')
  await input.fill(value)
  await input.press('Enter')
}

test('keys set at two times move a layer between them, without moving it in the design', async () => {
  const { page } = editor
  const card = await createBanner(page)
  const timeline = await openTimeline(page)

  await goTo(page, timeline, 0)
  await setValue(timeline.getByLabel('Position X'), '80')
  await goTo(page, timeline, 1000)
  await setValue(timeline.getByLabel('Position X'), '0')
  await expect(timeline.locator('[data-slot="timeline-key"]')).toHaveCount(2)

  // Shown on its way, the card is still where the design has it.
  await goTo(page, timeline, 100)
  await expect(timeline.getByLabel('Position X')).not.toHaveText(/^X?\s*0$/)
  const placed = await layer(page, card)
  expect(placed).toMatchObject({ x: 40, width: 120 })
  expect(placed?.animation).toContain('kalka-key-position')

  await editor.canvas.canvas.focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(timeline.locator('[data-slot="timeline-key"]')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => (await layer(page, card))?.animation).toBe('')
})

test('dragging the bar of a preset plays it later', async () => {
  const { page } = editor
  const card = await createBanner(page)
  await page.getByRole('tab', { name: 'Prototype' }).click()
  await page.getByTestId('prototype-animation').getByRole('radio', { name: 'Zoom' }).click()
  const timeline = await openTimeline(page)

  const bar = await boxOf(timeline.locator('[data-slot="timeline-bar"]'))
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2)
  await page.mouse.down()
  // As far as it is long, which is as long as it plays.
  await page.mouse.move(bar.x + bar.width * 1.5, bar.y + bar.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect
    .poll(async () => (await layer(page, card))?.animation)
    .toMatch(/^kalka-zoom 500ms .* 500ms both$/)
})

test('a frame exports as a GIF of its own size', async () => {
  const { page } = editor
  // Without a dialog to choose a place in, the file is downloaded.
  await page.evaluate(() => {
    window.showSaveFilePicker = undefined
  })
  await createBanner(page)
  await page.getByRole('tab', { name: 'Prototype' }).click()
  await page.getByTestId('prototype-animation').getByRole('radio', { name: 'Slide in' }).click()
  const timeline = await openTimeline(page)

  await timeline.getByRole('button', { name: 'Export video' }).click()
  const dialog = page.getByRole('dialog', { name: 'Export video' })
  await dialog.getByLabel('Format').click()
  await page.getByRole('option', { name: 'GIF' }).click()
  const downloaded = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export video' }).click()
  const file = await downloaded
  expect(file.suggestedFilename()).toBe('Banner.gif')

  const chunks: Buffer[] = []
  for await (const chunk of await file.createReadStream()) chunks.push(Buffer.from(chunk))
  const gif = Buffer.concat(chunks)
  expect(gif.toString('latin1', 0, 6)).toBe('GIF89a')
  expect([gif.readUInt16LE(6), gif.readUInt16LE(8)]).toEqual([400, 200])
  await expect(dialog).toBeHidden()
})
