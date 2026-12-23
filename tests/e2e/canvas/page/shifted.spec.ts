import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { writtenCode } from '#tests/helpers/drawn-page'
import { answerOpenDialog, answerSaveDialog, savedFile } from '#tests/helpers/editor/files'
import { writePage } from '#tests/helpers/written-html'

// A page may draw an element away from where it lays it out, most often to center it. Its layer
// keeps the place the page gives it, and is found, outlined and dragged where it shows.

const page = (modal: string, css = '') => `<style>
  .page { position: relative; width: 800px; height: 600px; background: #eee }
  .modal { width: 300px; height: 200px; background: #fff }
  .modal p { margin: 20px; width: 100px; height: 40px }
  ${css}
</style><main class="page"><div class="modal" style="${modal}"><p>Sign in</p></div></main>`

const CENTERED = 'position: absolute; left: 50%; top: 50%; '
const BY_TRANSFORM = page(`${CENTERED}transform: translate(-50%, -50%)`)

/** Where the element drawn for a selector is on screen, and if handles stand on its corners. */
function shown(page: Page, selector: string) {
  return page.evaluate((selector) => {
    const store = window.kalka?.getStore?.()
    const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
    const box = frame?.contentDocument?.querySelector(selector)?.getBoundingClientRect()
    if (!store || !frame || !box) return null
    const { zoom } = store.state
    const at = frame.getBoundingClientRect()
    const handles = [...document.querySelectorAll('[data-test-id="svg-overlay"] rect')]
      .map((shape) => shape.getBoundingClientRect())
      .filter(({ width }) => width > 0 && width < 12)
      .map(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))
    const drawn = { x: at.x + box.x * zoom, y: at.y + box.y * zoom }
    return {
      zoom,
      x: Math.round(drawn.x),
      y: Math.round(drawn.y),
      middle: { x: drawn.x + (box.width * zoom) / 2, y: drawn.y + (box.height * zoom) / 2 },
      isOutlined: [drawn, { x: drawn.x + box.width * zoom, y: drawn.y + box.height * zoom }].every(
        (corner) =>
          handles.some((handle) => Math.hypot(handle.x - corner.x, handle.y - corner.y) < 2)
      )
    }
  }, selector)
}

const drawn = async (page: Page, selector = '.modal') => {
  const box = await shown(page, selector)
  if (!box) throw new Error(`${selector} isn't drawn`)
  return box
}

/** What is selected: an element's classes, or the words of a text. */
const selected = (page: Page) =>
  page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const [id] = store?.state.selectedIds ?? []
    const node = id ? store?.graph.getNode(id) : undefined
    return node && (node.text || node.htmlClasses.join(' '))
  })

/** Clicks what is drawn for `.modal`, and expects its layer selected and outlined there. */
async function expectFound(page: Page) {
  await page.evaluate(() => window.kalka?.getStore?.().clearSelection())
  const { x, y, zoom } = await drawn(page)
  await page.mouse.click(x + 12 * zoom, y + 12 * zoom)
  await expect.poll(() => selected(page)).toBe('modal')
  await expect.poll(async () => (await drawn(page)).isOutlined).toBe(true)
}

for (const [how, html] of [
  ['its style', BY_TRANSFORM],
  ['a class', page(CENTERED, '.modal { transform: translate(-50%, -50%) }')],
  ['the translate property', page(`${CENTERED}translate: -50% calc(-50% + 10px)`)],
  ['a turn about its corner', page('transform: rotate(0deg) translate(200px, 100px)')]
])
  test(`an element moved by ${how} is clicked and outlined where it shows`, async ({ page }) => {
    const canvas = await writePage(page, html)
    await expectFound(page)
    // Where it would be without its shift there is only the page.
    const { middle, zoom } = await drawn(page)
    await page.evaluate(() => window.kalka?.getStore?.().clearSelection())
    await page.mouse.click(middle.x + 160 * zoom, middle.y + 110 * zoom)
    expect(await selected(page)).not.toBe('modal')
    canvas.assertNoErrors()
  })

test('what a moved element holds is found where it shows', async ({ page }) => {
  await writePage(page, BY_TRANSFORM)
  await expectFound(page)
  const { middle } = await drawn(page, '.modal p')
  await page.mouse.dblclick(middle.x, middle.y)
  await expect.poll(() => selected(page)).toBe('Sign in')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await drawn(page, '.modal p')).isOutlined).toBe(true)
})

test('a moved element follows the pointer that drags it, and goes back', async ({ page }) => {
  const canvas = await writePage(page, BY_TRANSFORM)
  await expectFound(page)
  const written = await writtenCode(page)
  const before = await drawn(page)
  await page.mouse.move(before.x + 200, before.y + 150)
  await page.mouse.down()
  await page.keyboard.down('Control')
  await page.mouse.move(before.x + 240, before.y + 180, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up('Control')
  await expect.poll(async () => (await drawn(page)).x).toBe(before.x + 40)
  expect((await drawn(page)).y).toBe(before.y + 30)
  await expect.poll(async () => (await drawn(page)).isOutlined).toBe(true)
  expect(await writtenCode(page)).toContain('transform: translate(-50%, -50%)')

  await page.evaluate(() => window.kalka?.getStore?.().undo.undo())
  expect(await writtenCode(page)).toBe(written)
  await expect.poll(async () => (await drawn(page)).x).toBe(before.x)
  await expectFound(page)
  canvas.assertNoErrors()
})

test('a layer dropped in a moved element stays under the pointer', async ({ page }) => {
  await writePage(
    page,
    BY_TRANSFORM.replace(
      '</main>',
      '<i style="position: absolute; left: 20px; top: 20px; width: 40px; height: 30px; background: red"></i></main>'
    )
  )
  const from = await drawn(page, 'i')
  const { middle } = await drawn(page)
  await page.mouse.click(from.middle.x, from.middle.y)
  await page.mouse.move(from.middle.x, from.middle.y)
  await page.mouse.down()
  await page.mouse.move(middle.x + 30, middle.y + 20, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await shown(page, '.modal > i')) !== null).toBe(true)
  const dropped = await drawn(page, '.modal > i')
  expect(Math.abs(dropped.middle.x - middle.x - 30)).toBeLessThan(6)
  expect(Math.abs(dropped.middle.y - middle.y - 20)).toBeLessThan(6)
})

/** Where the layer of `.modal` is in its parent, as the document has it. */
const placeOfModal = (page: Page) =>
  page.evaluate(() => {
    const layers = [...(window.kalka?.getStore?.().graph.getAllNodes() ?? [])]
    const modal = layers.find(({ htmlClasses }) => htmlClasses.includes('modal'))
    return modal && [modal.x, modal.y]
  })

test('a moved element is found where it shows once its file is open again', async ({ page }) => {
  const canvas = await writePage(page, BY_TRANSFORM)
  const written = await writtenCode(page)
  // Its place is the one its page lays it out at: only the canvas counts the shift.
  expect(await placeOfModal(page)).toEqual([400, 300])
  await answerSaveDialog(page, 'Shifted.kalka')
  await page.keyboard.press('ControlOrMeta+Shift+s')
  await expect.poll(async () => (await savedFile(page, 'Shifted.kalka')).size).toBeGreaterThan(0)

  await page.goto('about:blank')
  await page.goto('/?test')
  await canvas.waitForInit()
  await answerOpenDialog(page, 'Shifted.kalka')
  await page.keyboard.press('ControlOrMeta+o')
  await expect.poll(async () => (await shown(page, '.modal')) !== null).toBe(true)
  expect(await writtenCode(page)).toBe(written)
  expect(await placeOfModal(page)).toEqual([400, 300])
  await expectFound(page)
})

test('a moved element is found where it shows in a draft that is recovered', async ({ page }) => {
  await writePage(page, BY_TRANSFORM)
  await page.evaluate(() => window.kalka?.getStore?.().persistRecoveryNow())
  page.once('dialog', (dialog) => void dialog.accept())
  await page.reload()
  await page
    .getByRole('alertdialog', { name: 'Recover unsaved work' })
    .getByRole('button', { name: 'Restore' })
    .click()
  await expect.poll(async () => (await shown(page, '.modal')) !== null).toBe(true)
  await expectFound(page)
})
