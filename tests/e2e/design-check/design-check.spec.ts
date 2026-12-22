import { expect, test } from '@playwright/test'

import type { Vector } from '@kalka/scene-graph'

import { DesignCheck } from '#tests/helpers/editor/design-check'
import { place } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { boxOf, useEditor, type LayerPlan } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

const editor = useEditor('/?test&no-rulers')
const lint = new DesignCheck(editor)

const WHITE = solidPaint(1, 1, 1)
const BRAND = solidPaint(0.23, 0.51, 0.96)

const CARD = place(80, 120, 320, 200)
const CLOSE = place(340, 140, 24, 20)

/** Beside the top right corner of the Close button, which is too small to touch. */
const CLOSE_MARKER = { x: CARD.x + CLOSE.x + CLOSE.width + 12, y: CARD.y + CLOSE.y - 12 }

function paleText(name: string, text: string, at: Vector, grey = 0.82) {
  const fills = [solidPaint(grey, grey, grey)]
  const layer: LayerPlan = { type: 'TEXT', name, text, ...at, width: 200, height: 24 }
  return { ...layer, fontSize: 16, fills }
}

/**
 * A card with one issue of each kind: a caption that is hard to read, a button that is hard to
 * touch, and a swatch in the brand's color without its variable.
 */
async function drawCard(...more: LayerPlan[]) {
  await editor.page.evaluate((color) => {
    const graph = window.kalka?.getStore?.().graph
    if (!graph) throw new Error('No open document')
    const { id } = graph.createCollection('Colors')
    graph.createVariable('Colors/Brand/500', 'COLOR', id, color)
  }, BRAND.color)
  return editor.arrange([
    {
      type: 'FRAME',
      name: 'Card',
      ...CARD,
      fills: [WHITE],
      holds: [
        paleText('Caption', 'Pale caption', { x: 24, y: 24 }),
        { type: 'RECTANGLE', name: 'Swatch', ...place(24, 80, 96, 64), fills: [BRAND] },
        { type: 'FRAME', name: 'Close button', ...CLOSE, fills: [WHITE] },
        ...more
      ]
    }
  ])
}

test.afterEach(() => editor.page.getByRole('tab', { name: 'Layers' }).click())

test('Lint sorts the issues by rule, and each row leads to its layer', async () => {
  const { Caption } = await drawCard()
  await lint.open()
  for (const rule of ['Small touch target', 'Unbound color']) {
    await expect(lint.panel.getByText(rule)).toBeVisible()
  }

  const { row } = lint.issue(Caption)
  await expect(row).toContainText('Caption')
  await expect(row).toContainText(':1')
  await row.hover()
  await expect.poll(() => lint.outlined()).toBe(Caption)
  await row.click()
  await expect.poll(editor.selection).toEqual([Caption])
  await expect(row).toHaveAttribute('aria-current', 'true')

  await lint.panel.getByRole('button', { name: 'Rules' }).first().hover()
  await expect.poll(() => lint.outlined()).toBeNull()
})

test('a color is bound to the variable that has it, and undo takes the binding back', async () => {
  const { Swatch } = await drawCard()
  await lint.open()
  const rule = lint.panel.getByText('Unbound color')
  // The group of a mere suggestion starts closed.
  await rule.click()
  await expect(lint.issue(Swatch).row).toContainText('Brand/500')
  await lint.fix(Swatch, 'Bind to Colors/Brand/500')
  await expect(rule).toHaveCount(0)

  const bound = await editor.page.evaluate((id) => {
    const graph = window.kalka?.getStore?.().graph
    const variable = graph?.getNode(id)?.boundVariables['fills/0/color']
    return variable ? graph?.variables.get(variable)?.name : null
  }, Swatch)
  expect(bound).toBe('Colors/Brand/500')

  await editor.press('Mod+z')
  await expect(rule).toBeVisible()
  expect((await editor.layer(Swatch)).boundVariables).toEqual({})
})

test('a fix changes its own layer and no other', async () => {
  const { Caption, Footnote } = await drawCard({
    type: 'TEXT',
    name: 'Footnote',
    text: 'Small print',
    ...place(24, 160, 200, 14),
    fontSize: 10,
    fills: [solidPaint(0, 0, 0)]
  })
  await lint.open()
  await lint.fix(Footnote, 'Change to 12 px')
  await expect(lint.panel.getByText('Small text')).toHaveCount(0)
  expect((await editor.layer(Footnote)).fontSize).toBe(12)
  expect((await editor.layer(Caption)).fontSize).toBe(16)
})

test('a rule is turned off where it speaks, and back on from the Rules menu', async () => {
  await drawCard()
  await lint.open()
  const rule = lint.panel.getByText('Small touch target')
  await rule.hover()
  await lint.panel
    .locator('[data-rule-id="touch-target-size"]')
    .getByRole('button', { name: 'Rule actions' })
    .click()
  await editor.page.getByRole('menuitem', { name: 'Turn off rule' }).click()
  await expect(rule).toHaveCount(0)

  await lint.panel.getByRole('button', { name: 'Rules' }).first().click()
  await editor.page.getByRole('menuitem', { name: 'Turn 1 rules back on' }).click()
  await expect(rule).toBeVisible()
})

test('a marker on the canvas says what is wrong, and opens Lint there', async () => {
  const { 'Close button': close } = await drawCard()
  await lint.pointAt(CLOSE_MARKER)
  await expect(lint.tooltip).toContainText('Close button')
  await expect(lint.tooltip).toContainText('Small touch target')
  await expect.poll(() => lint.outlined()).toBe(close)

  await editor.canvas.waitForRender()
  const { x, y } = await editor.spot(60, 100)
  const picture = await editor.page.screenshot({ clip: { x, y, width: 640, height: 260 } })
  expect(picture).toMatchSnapshot('design-check-marker-hover.png')

  await editor.click(CLOSE_MARKER.x, CLOSE_MARKER.y)
  await expect(lint.tooltip).toHaveCount(0)
  await expect.poll(editor.selection).toEqual([close])
  await expect(lint.tab).toHaveAttribute('aria-selected', 'true')
  await expect(lint.issue(close).row).toBeVisible()
})

test('an issue out of view is pinned to the edge it is behind, the worst one first', async () => {
  const { Caption } = await drawCard()
  await lint.open()
  const canvas = await boxOf(editor.canvas.canvas)
  const away = -1000
  await editor.lookAt({ panX: away })

  // The pin is where the line from the middle of the canvas to the caption crosses the inside
  // edge: the pill keeps 12 px from the border, and is 16 px wide.
  const middle = { x: canvas.width / 2, y: canvas.height / 2 }
  const caption = { x: CARD.x + 124 + away, y: CARD.y + 36 }
  const slope = (caption.y - middle.y) / (caption.x - middle.x)
  const pin = { x: 20, y: middle.y - slope * (middle.x - 12) }

  await lint.pointAt(pin)
  await expect(lint.tooltip).toContainText('Further left, out of view')
  await expect(lint.tooltip).toContainText('Low text contrast')
  await editor.canvas.waitForRender()
  const clip = { x: canvas.x, y: canvas.y + pin.y - 20, width: 33, height: 40 }
  const picture = await editor.page.screenshot({ clip })
  expect(picture).toMatchSnapshot('design-check-edge-pin-hover.png')

  await editor.canvas.click(pin.x, pin.y)
  await expect.poll(editor.selection).toEqual([Caption])
  await expect.poll(async () => (await editor.view()).panX).toBeGreaterThan(away)
  await expect(lint.issue(Caption).row).toBeVisible()
})

test('the other pages are checked too, in the page list and for the whole document', async () => {
  await drawCard()
  const cartCaption = await editor.page.evaluate(
    ({ caption: { type, ...caption }, white }) => {
      const graph = window.kalka?.getStore?.().graph
      if (!graph) throw new Error('No open document')
      const { id: page } = graph.addPage('Checkout')
      const cart = { name: 'Cart', width: 300, height: 160, fills: [white] }
      const { id: parent } = graph.createNode('FRAME', page, cart)
      return graph.createNode(type, parent, caption).id
    },
    { caption: paleText('Cart caption', 'Pale', { x: 20, y: 20 }, 0.85), white: WHITE }
  )

  const count = editor.page
    .getByTestId('pages-item')
    .filter({ hasText: 'Checkout' })
    .locator('[data-issue-severity="error"]')
  await expect(count).toHaveText('1')
  await expect(count).toHaveAccessibleName('Errors: 1')

  await lint.open()
  await expect(lint.issue(cartCaption).row).toHaveCount(0)
  await lint.panel.getByRole('button', { name: 'Document' }).click()
  await expect(lint.issue(cartCaption).row).toContainText('On Checkout')
  await lint.issue(cartCaption).row.click()
  await expect
    .poll(async () => (await editor.pages()).find(({ open }) => open)?.name)
    .toBe('Checkout')
  await expect.poll(editor.selection).toEqual([cartCaption])
})

test('Design issues of the View menu clears the canvas and the layer list of marks', async () => {
  await drawCard()
  await expect.poll(() => lint.markers()).toBeGreaterThan(0)
  // Closed, the card answers for what is inside it.
  const mark = editor.page
    .getByTestId('layers-item')
    .filter({ hasText: 'Card' })
    .locator('[data-issue-severity="error"]')
  await expect(mark).toHaveAccessibleName('Errors or warnings inside')

  const toggle = async (was: boolean) => {
    const menu = await openAppMenu(editor.page, 'View')
    const item = menu.getByRole('menuitemcheckbox', { name: 'Design issues' })
    await expect(item).toHaveAttribute('aria-checked', String(was))
    await item.click()
  }
  await toggle(true)
  await expect.poll(() => lint.markers()).toBe(0)
  await expect(mark).toHaveCount(0)
  await editor.canvas.hover(CLOSE_MARKER.x + 1, CLOSE_MARKER.y)
  await expect(lint.tooltip).toHaveCount(0)

  await toggle(false)
  await expect.poll(() => lint.markers()).toBeGreaterThan(0)
  await expect(mark).toBeVisible()
})
