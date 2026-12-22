import { expect, test, type Locator } from '@playwright/test'

import { DesignPanel } from '#tests/helpers/editor/design-panel'
import { place } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'

/**
 * The panel leaves the page while a drawing tool is in hand, and comes back as it was: the same
 * elements, up to date, with nothing half done in them.
 */
const editor = useEditor()
const panel = new DesignPanel(editor)
const width = () => panel.number('Width')

let card = ''

test.beforeEach(async () => {
  const fills = [solidPaint(1, 1, 1)]
  const ids = await editor.arrange([
    { type: 'FRAME', name: 'Card', fills, ...place(100, 100, 320, 120) }
  ])
  card = ids.Card
  await editor.select(card)
  await panel.expectNumbers({ Width: 320 })
})
test.afterEach(() => editor.page.mouse.up())

/** Takes a tool without the keyboard, which a field or a held mouse may have. */
async function take(tool: 'FRAME' | 'SELECT') {
  await editor.page.evaluate((next) => window.kalka?.getStore?.().setTool(next), tool)
  await expect(width()).toHaveCount(tool === 'FRAME' ? 0 : 1)
}

/** Remembers an element of the page, to recognize it and to count what is written to it. */
async function keepAnEyeOn(locator: Locator) {
  const watched = await locator.evaluateHandle((element) => {
    const seen = { writes: 0 }
    const observer = new MutationObserver((records) => {
      seen.writes += records.length
    })
    observer.observe(element, { attributes: true, childList: true, subtree: true })
    return { element, observer, seen }
  })
  return {
    isStill: (now: Locator) => now.evaluate((element, kept) => element === kept.element, watched),
    /** What the element shows, whether it is in the page, and the writes while `during` ran. */
    async whileIdle(during: () => Promise<void>) {
      await watched.evaluate(({ observer, seen }) => {
        observer.takeRecords()
        seen.writes = 0
      })
      await during()
      return watched.evaluate(async ({ element, seen }) => {
        await new Promise(requestAnimationFrame)
        const value = element.getAttribute('aria-valuenow')
        return { inPage: element.isConnected, value, writes: seen.writes }
      })
    },
    async forget() {
      await watched.evaluate(({ observer }) => observer.disconnect())
      await watched.dispose()
    }
  }
}

test('the panel sleeps while a tool is in hand, and wakes up current', async () => {
  const field = await keepAnEyeOn(width())
  await take('FRAME')
  await editor.canvas.waitForRender()
  const asleep = await field.whileIdle(() =>
    editor.page.evaluate((id) => {
      const graph = window.kalka?.getStore?.().graph
      for (let step = 1; step <= 60; step++) graph?.updateNodePreview(id, { width: 320 + step })
    }, card)
  )
  expect(asleep).toEqual({ inPage: false, value: '320', writes: 0 })

  await take('SELECT')
  await panel.expectNumbers({ Width: 380 })
  expect(await field.isStill(width())).toBe(true)
  for (let again = 0; again < 2; again++) {
    await take('FRAME')
    await take('SELECT')
    expect(await field.isStill(width())).toBe(true)
  }
  await field.forget()
})

test('a frame drawn next is shown by the same panel', async () => {
  const field = await keepAnEyeOn(width())
  const drawn = await editor.draw('f', 500, 350, 120, 80)
  expect(drawn.id).not.toBe(card)
  await panel.expectNumbers({ Width: 120 })
  expect(await field.isStill(width())).toBe(true)
  await field.forget()
})

test('a width left half typed is dropped, and the field works as before', async () => {
  await panel.typeNumber('Width', '999', false)
  await take('FRAME')
  await take('SELECT')
  await panel.expectNumbers({ Width: 320 })

  await panel.typeNumber('Width', '400')
  await panel.expectNumbers({ Width: 400 })
  // The keyboard is back with the canvas: Backspace deletes the layer, and stays in the app.
  const address = editor.page.url()
  await editor.press('Backspace')
  await expect(width()).toHaveCount(0)
  expect(await editor.layers()).toEqual([])
  expect(editor.page.url()).toBe(address)
})

test('typing over a width that follows a variable, then leaving, keeps it bound', async () => {
  const variable = await editor.page.evaluate((id) => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('No open document')
    const sizes = store.graph.createCollection('Sizes')
    const wide = store.graph.createVariable('Card/wide', 'FLOAT', sizes.id, 320)
    store.bindVariable(id, 'width', wide.id)
    return wide.id
  }, card)
  await panel.typeNumber('Width', '999', false)
  await take('FRAME')
  await take('SELECT')
  await panel.expectNumbers({ Width: 320 })
  expect((await editor.layer(card)).boundVariables.width).toBe(variable)
  expect(await isEditing()).toBe(false)
})

/** Whether the document is in the middle of a gesture or of typing. */
function isEditing() {
  return editor.page.evaluate(() => window.kalka?.getStore?.().isInteractiveEditing())
}

test('an open color picker closes with the panel, and stays closed when it returns', async () => {
  const swatch = panel.section('Fill').getByTestId('fill-picker-swatch')
  const picker = editor.page.getByRole('dialog')
  await swatch.click()
  await expect(picker).toBeVisible()
  await take('FRAME')
  await expect(picker).toHaveCount(0)
  await take('SELECT')
  await editor.canvas.waitForRender()
  await expect(picker).toHaveCount(0)

  await swatch.click()
  await expect(picker).toBeVisible()
  await editor.press('Escape')
  await expect(picker).toHaveCount(0)
})

test('a scrub still held when the panel goes is taken back', async () => {
  await panel.holdScrub('Width', 40)
  await panel.expectNumbers({ Width: 360 })
  await take('FRAME')
  expect((await editor.layer(card)).width).toBe(320)
  expect(await isEditing()).toBe(false)
  await editor.page.mouse.up()

  await take('SELECT')
  await panel.expectNumbers({ Width: 320 })
  // Nothing of the scrub is in the history: one undo takes back the edit made after it.
  await panel.typeNumber('Width', '400')
  await panel.expectNumbers({ Width: 400 })
  await editor.page.evaluate(() => window.kalka?.getStore?.().undoAction())
  await panel.expectNumbers({ Width: 320 })
})
