import type { Locator } from '@playwright/test'

import { boxOf } from '#tests/helpers/editor/session'
import { expect, test } from '#tests/helpers/editor/settings'

for (const [reducedMotion, unfolds, folds] of [
  ['no-preference', 'collapsible-down', 'collapsible-up'],
  ['reduce', 'none', 'none']
] as const) {
  test(`a group of tools folds and unfolds with ${reducedMotion} motion`, async ({
    page,
    settings
  }) => {
    const group = settings.button('Read-only tools')
    const tool = settings.toggle('get_selection')
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.emulateMedia({ reducedMotion })
    await settings.open('MCP')
    // Settings is a page: it takes the whole window.
    await expect(settings.window).toHaveCSS('width', '1280px')
    await page.getByTestId('settings-choose-tools').click()

    await expect(tool).toBeVisible()
    await group.click()
    await expect(tool).toBeHidden()
    expect(await animationAfterClick(group)).toBe(unfolds)
    await expect(tool).toBeVisible()
    const content = page.locator(`[id="${await group.getAttribute('aria-controls')}"]`)
    expect((await boxOf(content)).height).toBeGreaterThan(0)
    expect(await animationAfterClick(group)).toBe(folds)

    // Unfolded again before it is done folding, it stays open.
    await group.click()
    await expect(group).toHaveAttribute('aria-expanded', 'true')
    await expect(tool).toBeVisible()
    await group.click()
    await expect(tool).toBeHidden()
    await expect(page.getByTestId('app-settings-back')).toBeVisible()
  })
}

test('the app asks before it turns Settings away from a model being written', async ({
  page,
  settings
}) => {
  const answer = (name: string) => settings.question.getByRole('button', { name, exact: true })
  // As a link to a page of Settings elsewhere in the app does.
  const sendToImages = () =>
    page.evaluate(async () => {
      const path = '/src/app/settings/open.ts'
      const { openSettings } = await import(path)
      openSettings('media')
    })
  await settings.open('Models')
  await page.getByTestId('settings-add-model').click()
  await settings.field('Name').fill('Keep this draft')

  await sendToImages()
  await answer('Keep editing').click()
  await expect(settings.field('Name')).toHaveValue('Keep this draft')

  await sendToImages()
  await answer('Discard').click()
  await expect(settings.window.getByRole('button', { name: /Pexels/ })).toBeVisible()
})

test('clearing the key of a model waits for Save', async ({ page, settings }) => {
  const clear = page.getByTestId('provider-settings-clear-key')
  const model = settings.model('Credential retention test')
  const saved = await page.evaluateHandle(async () => {
    const path = '/src/app/ai/models/index.ts'
    const models = await import(path)
    const { connectionId } = models.saveModelProfileDraft(
      Object.assign(models.createModelProfileDraft(), {
        name: 'Credential retention test',
        providerID: 'openai',
        customModelID: 'test-only-model'
      })
    )
    await models.setModelConnectionAPIKey(connectionId, 'test-only-secret')
    return { key: () => models.modelConnectionCredentialStatus(connectionId) }
  })
  const key = () => saved.evaluate((connection) => connection.key())
  await settings.open('Models')

  await model.click()
  await clear.click()
  expect(await key()).toBe('configured')
  await settings.button('Cancel').click()

  await model.click()
  await expect(clear).toBeVisible()
  await clear.click()
  await settings.button('Save model').click()
  await expect(model).toBeVisible()
  expect(await key()).toBe('missing')
  await saved.dispose()
})

/** Clicks what folds a group, and names the animation its content starts with. */
function animationAfterClick(trigger: Locator): Promise<string> {
  return trigger.evaluate(async (button) => {
    const content = document.getElementById(button.getAttribute('aria-controls') ?? '')
    if (!content) throw new Error('The button names no content to fold')
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(requestAnimationFrame)
    return getComputedStyle(content).animationName
  })
}
