import { expect, test } from '@playwright/test'

import { place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'
import { testPath } from '#tests/helpers/paths'

const editor = useEditor()
const TRACED = 'https://cdn.recraft.ai/mock.svg'
const vectorize = () => editor.page.getByTestId('context-vectorize')

/** Stands in for Recraft: it answers any picture with the same shield, drawn in several paths. */
test.beforeAll(async () => {
  await editor.page.route('**/external.api.recraft.ai/**', (route) =>
    route.fulfill({ json: { image: { url: TRACED } } })
  )
  await editor.page.route(TRACED, (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      path: testPath('fixtures/vectorize/euro_shield.recraft.svg')
    })
  )
})

/** A rectangle filled with a picture, as dropping an image leaves one. */
async function placePicture() {
  const imageHash = await editor.page.evaluate(async () => {
    const canvas = new OffscreenCanvas(120, 80)
    const ink = canvas.getContext('2d')
    if (!ink) throw new Error('No 2D canvas')
    ink.fillStyle = 'steelblue'
    ink.fillRect(0, 0, canvas.width, canvas.height)
    const file = await canvas.convertToBlob({ type: 'image/png' })
    const store = window.kalka?.getStore?.()
    return store?.storeImage(new Uint8Array(await file.arrayBuffer()))
  })
  const color = { r: 0, g: 0, b: 0, a: 1 }
  const { Picture } = await editor.arrange([
    {
      type: 'RECTANGLE',
      name: 'Picture',
      ...place(180, 180, 120, 80),
      fills: [
        { type: 'IMAGE', color, visible: true, opacity: 1, imageHash, imageScaleMode: 'FILL' }
      ]
    }
  ])
  return Picture
}

/** Opens Arrange and mask, where conversions sit, on the layer at a point. */
async function openArrange(x: number, y: number) {
  await editor.click(x, y, 'right')
  await editor.page.getByTestId('context-arrange').click()
}

test('Convert to vector is offered for a picture, and for nothing else', async () => {
  await placePicture()
  await openArrange(240, 220)
  await expect(vectorize()).toBeVisible()
  await editor.press('Escape', 'Escape')
  await expect(editor.page.getByRole('menu')).toHaveCount(0)

  await editor.draw('r', 400, 400, 60, 60)
  await editor.click(430, 430, 'right')
  await expect(editor.page.getByRole('menu')).toBeVisible()
  await expect(vectorize()).toHaveCount(0)
})

test('the first time, it asks for a key; then a picture becomes paths, and undo restores it', async () => {
  const picture = await placePicture()
  await openArrange(240, 220)
  await vectorize().click()

  const settings = editor.page.getByTestId('app-settings')
  await expect(settings.locator('[data-drawing-settings="vectorize"]')).toContainText('Recraft')
  const provider = settings.locator('[data-media-key="recraft"]')
  await provider.click()
  await editor.page.getByTestId('provider-settings-api-key').fill('test-recraft-key')
  await editor.page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(provider).toContainText('Configured')
  await editor.page.getByTestId('app-settings-back').click()
  await expect(settings).toHaveCount(0)
  expect(await editor.layers()).toMatchObject([{ id: picture, type: 'RECTANGLE' }])

  await openArrange(240, 220)
  await vectorize().click()
  await expect.poll(async () => (await editor.layers()).map(({ type }) => type)).toEqual(['FRAME'])
  const traced = await editor.selected()
  const parts = await Promise.all(traced.childIds.map((id) => editor.layer(id)))
  expect(parts.filter(({ type }) => type === 'VECTOR').length).toBeGreaterThan(1)

  await editor.canvas.undo()
  expect(await editor.layers()).toMatchObject([{ id: picture, type: 'RECTANGLE' }])
})
