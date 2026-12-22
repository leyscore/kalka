import type { Page } from '@playwright/test'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { boxOf } from '#tests/helpers/editor/session'

const editor = useEditorSetupWithClear('/?test&no-rulers')

/** A screen holding a list of three cards, each with an author, a price and a button. */
async function createList(page: Page) {
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const graph = store.graph
    const white = [
      { type: 'SOLID' as const, color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }
    ]
    const screen = graph.createNode('FRAME', store.state.currentPageId, {
      name: 'Shop',
      width: 480,
      height: 600,
      fills: white,
      layoutMode: 'VERTICAL',
      itemSpacing: 12
    })
    const list = graph.createNode('FRAME', screen.id, {
      name: 'Products',
      layoutMode: 'VERTICAL',
      itemSpacing: 8,
      width: 440,
      height: 300
    })
    const cards = [0, 1, 2].map((index) => {
      const card = graph.createNode('FRAME', list.id, {
        name: `Card ${index}`,
        layoutMode: 'HORIZONTAL',
        width: 440,
        height: 60
      })
      const author = graph.createNode('TEXT', card.id, { name: 'Seller', text: 'John Doe' })
      graph.createNode('TEXT', card.id, { text: '$49.00' })
      graph.createNode('TEXT', card.id, { text: 'Buy' })
      return { card: card.id, author: author.id }
    })
    store.select([list.id])
    store.zoomToFit()
    return { screen: screen.id, list: list.id, cards }
  })
}

function nodeText(page: Page, id: string) {
  return page.evaluate((nodeId) => window.kalka?.getStore?.().graph.getNode(nodeId)?.text, id)
}

function nodeStyle(page: Page, id: string) {
  return page.evaluate((nodeId) => window.kalka?.getStore?.().graph.getNode(nodeId)?.style, id)
}

/**
 * Clicks a row of an open submenu, moving to it as a hand does. A mouse that jumps there lands in
 * the menu underneath first, which closes the submenu.
 */
async function clickInSubmenu(page: Page, row: string) {
  const box = await boxOf(page.getByTestId(row))
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 })
  await page.getByTestId(row).click()
}

test('the canvas menu fills a list with examples, which undo takes back', async () => {
  const { page } = editor
  const { list, cards } = await createList(page)
  const author = cards[0]?.author ?? ''

  await page.evaluate((id) => window.kalka?.getStore?.().select([id]), list)
  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('canvas bounds')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await page.getByTestId('context-with-ai').click()
  await page.getByTestId('context-fill-examples').click()
  await clickInSubmenu(page, 'context-fill-realistic')

  await expect.poll(() => nodeText(page, author)).not.toBe('John Doe')
  const authors = await Promise.all(cards.map((card) => nodeText(page, card.author)))
  expect(new Set(authors).size).toBe(3)

  await editor.canvas.canvas.focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => nodeText(page, author)).toBe('John Doe')
})

test('the Prototype tab animates a layer with a preset, and removes it', async () => {
  const { page } = editor
  const { list } = await createList(page)

  await page.getByRole('tab', { name: 'Prototype' }).click()
  const section = page.getByTestId('prototype-animation')
  await section.getByRole('radio', { name: 'Cascade' }).click()
  await expect.poll(async () => (await nodeStyle(page, list))?.['--kalka-cascade']).toBeTruthy()
  await expect(section.locator('[data-property="animation-duration"]')).toBeVisible()
  await expect(section).toContainText('500 ms')
  await expect(section).not.toContainText('undefined')
  await expect(section).not.toContainText('NaN')

  await section.getByRole('radio', { name: 'Appear' }).click()
  await expect
    .poll(async () => (await nodeStyle(page, list))?.animation ?? '')
    .toContain('kalka-appear')

  await section.getByRole('button', { name: 'Remove animation' }).click()
  await expect.poll(async () => (await nodeStyle(page, list))?.animation).toBeUndefined()
})

test('the preview shows the prototype as a new user, without changing the file', async () => {
  const { page } = editor
  const { screen, cards } = await createList(page)
  await page.evaluate((id) => {
    const store = window.kalka?.getStore?.()
    store?.updateNodeWithUndo(id, {
      prototypeStartingPoint: { name: 'Flow 1', description: '', position: 'a0' }
    })
    store?.startPlay({ startId: id })
  }, screen)

  const presented = page.locator(`[data-present-frame="${screen}"]`)
  await expect(presented).toContainText('John Doe')
  const viewAs = page.locator('[data-property="preview-persona"]')
  await viewAs.getByText('New user', { exact: true }).click()
  await expect(presented).not.toContainText('John Doe')
  expect(await nodeText(page, cards[0]?.author ?? '')).toBe('John Doe')
})

test('the canvas menu fills a list with pasted data, a row per card, adding the cards it lacks', async () => {
  const { page } = editor
  const { list, cards } = await createList(page)

  const box = await editor.canvas.canvas.boundingBox()
  if (!box) throw new Error('canvas bounds')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await page.getByTestId('context-with-ai').click()
  await page.getByTestId('context-fill-examples').click()
  await clickInSubmenu(page, 'context-fill-data')

  await page
    .getByTestId('data-fill-source')
    .fill('seller,price\nAda Byron,19\nLin Chen,25.5\nSam Roe,80\nMia Park,12')
  await expect(page.getByTestId('data-fill-summary')).toHaveText('4 rows, 2 columns')
  await page.getByTestId('data-fill-apply').click()

  await expect.poll(() => nodeText(page, cards[0]?.author ?? '')).toBe('Ada Byron')
  const texts = await page.evaluate((id) => {
    const graph = window.kalka?.getStore?.().graph
    return graph?.getChildren(id).map((card) => graph.getChildren(card.id).map((node) => node.text))
  }, list)
  expect(texts).toEqual([
    ['Ada Byron', '$19.00', 'Buy'],
    ['Lin Chen', '$25.50', 'Buy'],
    ['Sam Roe', '$80.00', 'Buy'],
    ['Mia Park', '$12.00', 'Buy']
  ])

  // The notification's Undo takes the whole fill back, the cards it added included.
  await page
    .locator('[data-slot="toast"]')
    .filter({ hasText: 'with your data' })
    .getByRole('button', { name: 'Undo' })
    .click()
  await expect.poll(() => nodeText(page, cards[0]?.author ?? '')).toBe('John Doe')
  expect(
    await page.evaluate((id) => window.kalka?.getStore?.().graph.getChildren(id).length, list)
  ).toBe(3)
})

test('a slide takes a direction, and a hover effect plays in the preview', async () => {
  const { page } = editor
  // An earlier test leaves its preview open; the Prototype tab is the editor's.
  await page.evaluate(() => window.kalka?.getStore?.().stopPlay())
  const { screen, list } = await createList(page)

  await page.getByRole('tab', { name: 'Prototype' }).click()
  const section = page.getByTestId('prototype-animation')
  await section.getByRole('radio', { name: 'Slide in' }).click()
  await section
    .locator('[data-property="animation-direction"]')
    .getByRole('button', { name: 'Left' })
    .click()
  await expect.poll(async () => (await nodeStyle(page, list))?.['--kalka-from-x']).toBe('24px')

  const effects = page.getByTestId('prototype-hover-press')
  await effects.locator('[data-property="hover-effect"]').click()
  await page.getByRole('option', { name: 'Grow' }).click()
  await expect
    .poll(() =>
      page.evaluate((id) => window.kalka?.getStore?.().graph.getNode(id)?.htmlClasses, list)
    )
    .toContain('kalka-hover-grow')

  await page.evaluate((id) => {
    const store = window.kalka?.getStore?.()
    store?.updateNodeWithUndo(id, {
      prototypeStartingPoint: { name: 'Flow 1', description: '', position: 'a0' }
    })
    store?.startPlay({ startId: id })
  }, screen)
  const grows = page.locator(`[data-present-frame="${screen}"] .kalka-hover-grow`)
  await expect(grows).toHaveCount(1)
  await grows.hover()
  await expect.poll(() => grows.evaluate((element) => getComputedStyle(element).scale)).toBe('1.04')
})

test('the preview paints a fill bound to a colour variable', async () => {
  const { page } = editor
  await page.evaluate(() => window.kalka?.getStore?.().stopPlay())
  const { screen } = await createList(page)
  const button = await page.evaluate((id) => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const graph = store.graph
    const colors = graph.createCollection('Colors')
    const ink = graph.createVariable('ink', 'COLOR', colors.id, { r: 0.1, g: 0.1, b: 0.1, a: 1 })
    const button = graph.createNode('FRAME', id, {
      name: 'Order',
      width: 160,
      height: 48,
      fills: [{ type: 'SOLID', color: { r: 0.1, g: 0.1, b: 0.1, a: 1 }, opacity: 1, visible: true }]
    })
    graph.bindVariable(button.id, 'fills/0/color', ink.id)
    store.updateNodeWithUndo(id, {
      prototypeStartingPoint: { name: 'Flow 1', description: '', position: 'a0' }
    })
    store.startPlay({ startId: id })
    return button.id
  }, screen)
  expect(button).toBeTruthy()
  const presented = page.locator(`[data-present-frame="${screen}"]`)
  await expect(presented).toContainText('John Doe')
  const background = await presented.evaluate((host) => {
    const element = host.shadowRoot?.querySelector('[data-layer="Order"]') ?? null
    return element ? getComputedStyle(element).backgroundColor : null
  })
  expect(background).toBe('rgb(26, 26, 26)')
})
