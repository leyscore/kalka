import { expect, test } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { usePanel } from '#tests/helpers/panel'
import { propertySection } from '#tests/helpers/properties'

const bench = usePanel()

test('page background uses the shared paint field for hex and alpha', async () => {
  const section = propertySection(bench().page, 'Page')
  const channels = () =>
    bench().ask(({ editor }) => {
      const { r, g, b, a } = editor.state.pageColor
      return [r, g, b, a].map((channel) => Math.round(channel * 100))
    }, null)
  await expect(section).toBeVisible()

  await bench().type(section.getByRole('textbox', { name: 'Page background' }), '336699')
  expect((await channels()).slice(0, 3)).toEqual([20, 40, 60])
  const opacity = section.getByRole('spinbutton', { name: 'Opacity' })
  await opacity.click()
  await bench().type(opacity, '50')
  expect((await channels())[3]).toBe(50)
  bench().canvas.assertNoErrors()
})

test('a page without icons asks the Internet for no icon set', async ({ page }) => {
  const asked: string[] = []
  await page.route('https://api.iconify.design/**', (route) => {
    asked.push(route.request().url())
    return route.fulfill({ json: {} })
  })
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await expect(propertySection(page, 'Page')).toBeVisible()
  expect(asked).toEqual([])
})
