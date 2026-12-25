import { expect, test } from '@playwright/test'
import { toUint8Array } from 'js-base64'

import { pickMoreTool } from '#tests/helpers/editor/more-tools'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor()
/** A real PNG, of one pixel. */
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const asked: unknown[] = []

/** Stands in for fal, which answers with where to fetch the image. */
test.beforeAll(async () => {
  const { page } = editor
  await page.route('https://fal.run/**', (route) => {
    asked.push([route.request().url(), route.request().postDataJSON()])
    return route.fulfill({ json: { images: [{ url: 'https://v3b.fal.media/files/boat.png' }] } })
  })
  await page.route('https://v3b.fal.media/**', (route) =>
    route.fulfill({
      body: Buffer.from(toUint8Array(PNG)),
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' }
    })
  )
})

test('words, a model and a shape make an image layer, and undo takes it away', async () => {
  const { page } = editor
  const dialog = page.getByRole('dialog', { name: 'Generate image' })

  await pickMoreTool(page, 'generate-image')
  await dialog.getByTestId('generate-prompt').fill('A paper boat at sunrise')
  await dialog.getByTestId('generate-model').click()
  await page.getByRole('option', { name: 'Seedream 5.5' }).click()
  await dialog.getByTestId('generate-shape').click()
  await page.getByRole('option', { name: 'Wide 16:9' }).click()
  const payer = dialog.getByTestId('generate-payer')
  await payer.click()
  await page.getByRole('option', { name: 'fal.ai' }).click()
  await expect(payer).toContainText('Paid with fal.ai')
  await expect(dialog).toContainText('$0.03')

  // The key is typed over the dialog, which keeps what was asked and waits for Generate.
  await dialog.getByTestId('generate-add-key').click()
  await page.getByTestId('provider-settings-api-key').fill('test-fal-key')
  await page
    .getByTestId('settings-key-dialog')
    .getByRole('button', { name: 'Save', exact: true })
    .click()
  await expect(page.getByTestId('settings-key-dialog')).toHaveCount(0)
  await expect(dialog.getByTestId('generate-add-key')).toHaveCount(0)
  await expect(dialog.getByTestId('generate-prompt')).toHaveValue('A paper boat at sunrise')

  // Another can pay, and the price follows. Without its key nothing is asked of it.
  await payer.click()
  await page.getByRole('option', { name: 'OpenRouter' }).click()
  await expect(dialog).toContainText('$0.02')
  await dialog.getByTestId('generate-submit').click()
  await expect(page.getByRole('dialog', { name: 'OpenRouter', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('settings-key-dialog')).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await payer.click()
  await page.getByRole('option', { name: 'fal.ai' }).click()
  await dialog.getByTestId('generate-submit').click()

  await expect.poll(async () => (await editor.layers()).length).toBe(1)
  expect(await editor.selected()).toMatchObject({
    type: 'RECTANGLE',
    name: 'A paper boat at sunrise',
    fills: [{ type: 'IMAGE' }]
  })
  expect(asked).toEqual([
    [
      'https://fal.run/bytedance/seedream/v5.5/text-to-image',
      {
        prompt: 'A paper boat at sunrise',
        image_size: { width: 1536, height: 864 },
        output_format: 'png'
      }
    ]
  ])
  await editor.canvas.undo()
  expect(await editor.layers()).toEqual([])
})

test('an empty frame of a page written in HTML shows the image it is given', async () => {
  const { page } = editor
  const dialog = page.getByRole('dialog', { name: 'Generate image' })
  await page.evaluate(async () => {
    const html =
      '<main style="width: 600px"><div class="hero" style="height: 300px; background: #eee"></div></main>'
    await window.kalka?.test?.automation?.('tool', { name: 'write_html', args: { html } })
    const store = window.kalka?.getStore?.()
    const layers = [...(store?.graph.getAllNodes() ?? [])].filter(
      ({ writtenElement }) => writtenElement
    )
    store?.select(layers.slice(-1).map(({ id }) => id))
  })
  await pickMoreTool(page, 'generate-image')
  await dialog.getByTestId('generate-prompt').fill('A quiet harbour')
  await dialog.getByTestId('generate-submit').click()
  await expect(dialog).toHaveCount(0)
  const hero = page.frameLocator('iframe[data-kalka-artboard]').first().locator('.hero')
  await expect(hero).toHaveCSS('background-image', /^url\("(blob|data):/)
  await expect(hero).toHaveCSS('background-size', 'cover')
})
