import { expect, test } from '@playwright/test'

import { boxOf, type Point, useEditor } from '#tests/helpers/editor/session'

// The Link screens tool (X) draws arrows between screens, which stay on the canvas.

const editor = useEditor()

const FRAME = { type: 'FRAME' as const, width: 160, height: 120 }

/** The middle of each screen. */
const HOME = { x: 380, y: 180 }
const PRICING = { x: 280, y: 420 }
const LOGIN = { x: 500, y: 420 }

function site() {
  return editor.arrange([
    { ...FRAME, name: 'Home', x: 300, y: 120 },
    { ...FRAME, name: 'Pricing', x: 200, y: 360 },
    { ...FRAME, name: 'Login', x: 420, y: 360 }
  ])
}

/** The arrows as the overlay draws their labels. */
const label = (text: string) =>
  editor.page.getByTestId('svg-overlay').locator('text', { hasText: text })

async function link(from: Point, to: Point) {
  await editor.press('x')
  await editor.drag(from, to)
}

const hasArrows = (count: number) =>
  expect
    .poll(() =>
      editor.page.evaluate(() => {
        const store = window.kalka?.getStore?.()
        const page = store?.graph.getNode(store.state.currentPageId)
        const stored = page?.pluginData.find(({ key }) => key === 'screenArrows')?.value
        return stored ? stored.split('"from"').length - 1 : 0
      })
    )
    .toBe(count)

test('drags an arrow from a screen to another and names it', async () => {
  await site()
  await link(HOME, PRICING)
  const field = editor.page.getByRole('textbox', { name: 'Arrow label' })
  await expect(field).toBeFocused()
  await editor.page.keyboard.type('See prices')
  await editor.press('Enter')
  await expect(field).toHaveCount(0)
  await expect(label('See prices')).toBeVisible()

  // The tool stays, so the next page is linked right away; Escape leaves the label out.
  await editor.drag(HOME, LOGIN)
  await expect(field).toBeFocused()
  await editor.press('Escape')
  await hasArrows(2)

  await editor.press('Mod+z')
  await hasArrows(1)
})

test('changes a label by a double-click and deletes an arrow that was clicked', async () => {
  await site()
  await link(HOME, PRICING)
  await editor.page.keyboard.type('Prices')
  await editor.press('Enter', 'v')

  const placed = await boxOf(label('Prices'))
  const middle = [placed.x + placed.width / 2, placed.y + placed.height / 2] as const
  await editor.page.mouse.dblclick(...middle)
  await expect(editor.page.getByRole('textbox', { name: 'Arrow label' })).toHaveValue('Prices')
  await editor.page.keyboard.type('Plans')
  await editor.press('Enter')
  await expect(label('Plans')).toBeVisible()

  await editor.page.mouse.click(...middle)
  await editor.press('Delete')
  await hasArrows(0)
  expect(await editor.layers()).toHaveLength(3)
})

test('hides the arrows from the zoom menu, and the tool shows them again', async () => {
  await site()
  await link(HOME, PRICING)
  await editor.page.keyboard.type('Prices')
  await editor.press('Enter')
  await editor.page.getByTestId('zoom-dropdown-trigger').click()
  await editor.page.getByRole('menuitem', { name: 'Arrows between screens' }).click()
  await editor.press('Escape')
  await expect(label('Prices')).toHaveCount(0)
  await hasArrows(1)

  await editor.press('v', 'x')
  await expect(label('Prices')).toBeVisible()
})
