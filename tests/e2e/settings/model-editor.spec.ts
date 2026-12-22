import { boxOf } from '#tests/helpers/editor/session'
import { expect, test } from '#tests/helpers/editor/settings'

test('writing a model takes the page over, in place, and is not lost to Escape', async ({
  page,
  settings
}) => {
  const form = page.getByTestId('settings-model-editor')
  const back = page.getByTestId('app-settings-back')
  await settings.open('Models')
  await settings.window.evaluate((window) =>
    Promise.all(window.getAnimations().map(({ finished }) => finished))
  )
  const place = await boxOf(settings.window)

  await page.getByTestId('settings-add-model').click()
  await expect(form).toBeVisible()
  await expect(settings.window.getByText('Chat', { exact: true })).toBeHidden()
  await expect(settings.button('Back')).toHaveCount(0)
  await expect(back).toHaveCount(0)
  expect(await boxOf(settings.window)).toEqual(place)

  await settings.field('Name').fill('Draft profile')
  await settings.editor.press('Escape')
  await settings.question.getByRole('button', { name: 'Keep editing', exact: true }).click()
  await expect(settings.field('Name')).toHaveValue('Draft profile')

  await settings.button('Cancel').click()
  await expect(form).toHaveCount(0)
  await expect(back).toBeVisible()
  expect(await boxOf(settings.window)).toEqual(place)
})

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`the keyboard goes into the model form and back, with ${reducedMotion} motion`, async ({
    page,
    settings
  }) => {
    const add = page.getByTestId('settings-add-model')
    await page.emulateMedia({ reducedMotion })
    await page.setViewportSize({ width: 900, height: 700 })
    await settings.open('Models')
    if (reducedMotion === 'reduce') {
      await expect(settings.window).toHaveCSS('animation-name', 'none')
    }

    for (const round of [1, 2, 3]) {
      await test.step(`round ${round}`, async () => {
        await add.click()
        await expect(
          page.getByTestId('settings-model-editor').locator('input').first()
        ).toBeFocused()
        await settings.button('Cancel').click()
        await expect(add).toBeFocused()
        await expect(settings.window.getByRole('tabpanel')).toHaveCount(1)
      })
    }
    await settings.leave()
  })
}

test('a page of the document keeps its row height while it is renamed', async ({
  page,
  settings
}) => {
  const row = page.getByTestId('pages-row').first()
  const name = page.getByTestId('pages-item-input')
  await expect(row).toHaveCSS('height', '28px')

  await row.getByRole('button').dblclick()
  await expect(name).toBeVisible()
  await expect(row).toHaveCSS('height', '28px')

  await settings.editor.press('Escape')
  await expect(name).toHaveCount(0)
  await expect(row).toHaveCSS('height', '28px')
})
