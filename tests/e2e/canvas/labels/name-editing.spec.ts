import { expect, test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

const field = () => editor.page.getByRole('textbox', { name: 'Layer name' })
/** What the field stands on, in place of the name it edits. */
const plate = () => field().locator('xpath=../..')
const nameOf = async (id: string) => (await editor.layer(id)).name

for (const [shade, fill, ground, ink] of [
  ['dark', solidPaint(0.37, 0.37, 0.37), 'rgb(94, 94, 94)', 'rgb(255, 255, 255)'],
  ['light', solidPaint(0.92, 0.82, 0.38), 'rgb(235, 209, 97)', 'rgb(0, 0, 0)']
] as const) {
  test(`the name of a ${shade} section is edited in the look it is drawn in`, async () => {
    const { Components } = await editor.arrange([
      {
        ...box('Components', 280, 180, 120, 160),
        type: 'SECTION',
        fills: [fill]
      }
    ])
    await editor.doubleClick(128, 142)
    await expect(field()).toHaveValue('Components')
    await expect(plate()).toHaveCSS('height', '24px')
    await expect(plate()).toHaveCSS('background-color', ground)
    // The type of the name itself, so that opening it moves no letter.
    for (const [property, value] of [
      ['color', ink],
      ['font-size', '11px'],
      ['font-weight', '600']
    ]) {
      await expect(field()).toHaveCSS(property, value)
    }

    await editor.press('Escape')
    await expect(field()).toBeHidden()
    expect(await nameOf(Components)).toBe('Components')

    await editor.doubleClick(128, 142)
    await field().fill('Primitives')
    await editor.press('Enter')
    await expect(field()).toBeHidden()
    await expect.poll(() => nameOf(Components)).toBe('Primitives')
  })
}

// The points are on each name as Figma desktop 126 places it.
for (const { type, name, renamed, at } of [
  { type: 'FRAME', name: 'Card', renamed: 'Pricing card', at: { x: 126, y: 147 } },
  // A component's name comes after its icon.
  { type: 'COMPONENT', name: 'Button', renamed: 'Primary button', at: { x: 144, y: 148 } }
] as const) {
  test(`the name over a ${type.toLowerCase()} is renamed in place, and the layer stays selected`, async () => {
    const { [name]: id } = await editor.arrange([
      { ...box(name, 200, 150, 120, 160), type, fills: [solidPaint(1, 1, 1)] }
    ])
    await editor.doubleClick(at.x, at.y)
    await expect(field()).toHaveValue(name)
    await expect(plate()).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await field().fill(renamed)
    await editor.press('Enter')
    await expect(field()).toBeHidden()
    await expect.poll(() => nameOf(id)).toBe(renamed)
    expect(await editor.selection()).toEqual([id])
  })
}
