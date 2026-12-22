import { expect, test, type Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { openLayerSection } from '#tests/helpers/properties'

/**
 * The Project panel: what Kalka knows about the project, kept in the document. A brief written,
 * a rule added and taken back, a decision noted and explained, a link referenced, and how a
 * component is used, all read back from the document's memory.
 */

async function open(page: Page) {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await page.getByTestId('left-panel-instructions-tab').click()
  return page.getByTestId('project-panel')
}

function memory(page: Page) {
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    return store.graph.getNode(store.graph.rootId)?.projectMemory ?? null
  })
}

test('the brief and rules are kept in the document, and a removed rule comes back', async ({
  page
}) => {
  const panel = await open(page)
  await panel.getByTestId('project-brief-goal').fill('Book a repair in a minute')
  await panel.getByTestId('project-brief-goal').blur()

  const rule = panel.getByTestId('project-rule-input')
  await rule.fill('Never a purple gradient')
  await rule.press('Enter')
  await rule.fill('Buttons in capitals')
  await rule.press('Enter')
  const rules = panel.locator('[data-slot="project-rule"]')
  await expect(rules).toHaveCount(2)
  await expect.poll(async () => (await memory(page))?.brief.goal).toBe('Book a repair in a minute')

  await rules.first().hover()
  await rules.first().getByRole('button').click()
  await expect(rules).toHaveCount(1)
  // Undo sits in the Rules block, where the rule was, rather than in a notification.
  const undo = panel.getByTestId('project-rules').getByTestId('project-undo')
  await expect(undo).toContainText('Rule removed')
  await undo.getByRole('button', { name: 'Undo' }).click()
  await expect(rules).toHaveCount(2)
  await expect(undo).toHaveCount(0)
  await expect
    .poll(async () => (await memory(page))?.rules.map((entry) => entry.text))
    .toEqual(['Never a purple gradient', 'Buttons in capitals'])
})

test('a decision is noted, explained, and a link becomes a reference', async ({ page }) => {
  const panel = await open(page)
  const note = panel.getByTestId('project-decision-input')
  await note.fill('Titles in Inter Display')
  await note.press('Enter')
  const decision = panel.locator('[data-slot="project-decision"]')
  await expect(decision).toHaveCount(1)
  await decision.getByRole('button', { name: /why/i }).click()
  await decision.getByRole('textbox').fill('Reads better at large sizes')
  await decision.getByRole('textbox').blur()
  await expect
    .poll(async () => (await memory(page))?.decisions[0]?.why)
    .toBe('Reads better at large sizes')

  await panel.getByTestId('project-reference-add').click()
  await panel.getByTestId('project-reference-input').fill('linear.app')
  await panel.getByTestId('project-reference-input').press('Enter')
  await expect(panel.locator('[data-slot="project-reference"]')).toHaveCount(1)
  await expect
    .poll(async () => (await memory(page))?.references[0]?.url)
    .toBe('https://linear.app/')
})

test('a component says how it is used, in its Design tab', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const id = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    const node = store.graph.createNode('COMPONENT', store.state.currentPageId, {
      name: 'Button',
      width: 120,
      height: 40
    })
    store.select([node.id])
    return node.id
  })
  await openLayerSection(page, 'usage')
  const section = page.getByTestId('component-usage')
  await section.getByTestId('component-usage-add').click()
  await section.getByTestId('component-usage-when').fill('The one main action of a screen')
  await section.getByTestId('component-usage-when').blur()
  await expect
    .poll(async () => (await memory(page))?.components[id]?.when)
    .toBe('The one main action of a screen')
})
