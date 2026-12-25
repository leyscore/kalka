import { expect, test } from '@playwright/test'

import { pickMoreTool } from '#tests/helpers/editor/more-tools'
import { useEditor } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

const editor = useEditor()
const BOAT =
  '<svg viewBox="0 0 120 80"><path fill="#e11" d="M10 40H110L90 70H30Z"/><path fill="#eee" d="M60 5V38H25Z"/></svg>'
const asked: unknown[] = []

/** Stands in for Quiver, which answers with the drawing itself. */
test.beforeAll(async () => {
  await editor.page.route('**/api.quiver.ai/**', (route) => {
    asked.push(route.request().postDataJSON())
    return route.fulfill({ json: { data: [{ svg: BOAT, mime_type: 'image/svg+xml' }] } })
  })
})

test('a key is given once, then words and a model make layers, and undo takes them away', async () => {
  const { page } = editor
  const dialog = page.getByRole('dialog', { name: 'Generate SVG' })
  const prompt = dialog.getByTestId('generate-prompt')
  const generate = dialog.getByTestId('generate-submit')

  await pickMoreTool(page, 'generate-svg')
  await expect(prompt).toBeFocused()
  await prompt.fill('A red paper boat')
  await expect(generate).toBeDisabled()
  await dialog.getByTestId('generate-add-key').click()

  const settings = page.getByTestId('app-settings')
  await expect(settings.locator('[data-drawing-settings="svg"]')).toContainText('Arrow 2.5')
  const quiver = settings.locator('[data-media-key="quiver"]')
  await quiver.click()
  await settings.getByTestId('provider-settings-api-key').fill('test-quiver-key')
  await settings.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(quiver).toContainText('Configured')
  await page.getByTestId('app-settings-back').click()

  const menu = await openAppMenu(page, 'Object')
  await menu.getByRole('menuitem', { name: 'Generate SVG…' }).click()
  await expect(prompt).toHaveValue('A red paper boat')
  await dialog.getByTestId('generate-model').click()
  await page.getByRole('option', { name: 'Arrow 2.5 Telos' }).click()
  await expect(dialog).toContainText('$0.12')
  await generate.click()
  await expect(dialog).toHaveCount(0)

  await expect.poll(async () => (await editor.layers()).length).toBe(1)
  const drawing = await editor.selected()
  expect(drawing).toMatchObject({ type: 'FRAME', name: 'A red paper boat', width: 120 })
  expect(drawing.childIds).toHaveLength(2)
  expect(asked).toEqual([{ model: 'arrow-2.5-telos', prompt: 'A red paper boat' }])

  await editor.canvas.undo()
  expect(await editor.layers()).toEqual([])
})

test('a drawing lands whole in the middle of a view that is moved and zoomed', async () => {
  const { page } = editor
  const dialog = page.getByRole('dialog', { name: 'Generate SVG' })
  const middle = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('No document is open')
    const { x, y } = store.viewportCanvasCenter()
    Object.assign(store.state, { zoom: 0.5, panX: x - 2000, panY: y - 1000 })
    const small = store.graph.createNode('FRAME', store.state.currentPageId, {
      x: 3980,
      y: 1980,
      width: 40,
      height: 40
    })
    store.select([small.id])
    return { x: 4000, y: 2000 }
  })
  await pickMoreTool(page, 'generate-svg')
  await dialog.getByTestId('generate-prompt').fill('A blue paper boat')
  await dialog.getByTestId('generate-submit').click()
  await expect(dialog).toHaveCount(0)

  await expect.poll(async () => (await editor.layers()).length).toBe(2)
  const { name, x, y, width, height } = await editor.selected()
  expect(name).toBe('A blue paper boat')
  expect({ x: x + width / 2, y: y + height / 2 }).toEqual(middle)
})
