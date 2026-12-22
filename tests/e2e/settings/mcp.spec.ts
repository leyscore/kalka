import { expect, test } from '#tests/helpers/editor/settings'

const REQUIRED = /This field is required\./

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 390, height: 844 }
]) {
  test(`what agents may do is kept, and a cancelled connection is not, at ${viewport.width}px`, async ({
    page,
    settings
  }) => {
    const access = settings.choice('Browser agent access')
    await page.setViewportSize(viewport)
    await settings.open('MCP')
    await expect(settings.window.getByRole('heading', { name: 'Local server' })).toBeVisible()

    await page.getByTestId('settings-choose-tools').click()
    await page.getByRole('searchbox', { name: 'Search tools' }).fill('no-such-mcp-tool')
    await expect(page.getByText('No tools match your search.', { exact: true })).toBeVisible()

    await settings.turnTo('MCP')
    await expect(access).toHaveText('Off')
    await settings.pick(access, 'Inspect')
    await expect(
      page.getByText('Agents can inspect the document but cannot change it.', { exact: true })
    ).toBeVisible()

    await settings.draftConnection({ token: 'test-only-discarded-token' })
    await expect(page.getByText('Use with the AI and agents', { exact: true })).toBeVisible()
    await settings.button('Cancel').click()
    await settings.button('Add connection').click()
    await settings.button('Token').click()
    await expect(settings.field('Bearer token')).toHaveValue('')
    await settings.button('Cancel').click()

    await settings.comeBack('MCP')
    await expect(access).toHaveText('Inspect')
  })
}

test.describe('a new MCP connection', () => {
  test('is refused until its name and address are right, and keeps what was typed', async ({
    settings
  }) => {
    const name = settings.field('Connection name')
    const url = settings.field('MCP server URL')
    const token = settings.field('Bearer token')
    await settings.open('MCP')
    await settings.draftConnection()
    await settings.button('Save').click()
    await settings.expectRefused(name, REQUIRED)
    await expect(url).toHaveAttribute('aria-invalid', 'true')

    // Kalka's own server already has this name, and only the address is looked at first.
    await name.fill('kalka')
    await url.fill('http://example.com/mcp')
    await settings.button('Save').click()
    await expect(url).toHaveAttribute('aria-invalid', 'true')
    await url.fill('https://example.com/mcp')
    await settings.button('Token').click()
    await token.fill('test-only-unsaved-token')
    await settings.button('Save').click()
    await expect(name).toHaveAccessibleDescription(/Choose a unique name/)
    await expect(name).toHaveValue('kalka')
    await expect(token).toHaveValue('test-only-unsaved-token')

    await name.fill('Valid connection')
    await expect(name).toHaveAttribute('aria-invalid', 'false')
    await settings.button('Cancel').click()
    await settings.draftConnection()
    await expect(name).toHaveValue('')
    await expect(name).toHaveAttribute('aria-invalid', 'false')
  })

  test('is not left by mistake once something is typed in it', async ({ settings }) => {
    const name = settings.field('Connection name')
    await settings.open('MCP')
    await settings.draftConnection({ name: 'Temporary' })
    await settings.turnTo('Diagnostics')
    await expect(settings.question).toBeVisible()
    await settings.question.getByRole('button', { name: 'Keep editing' }).click()

    // Emptied again, there is nothing left to lose.
    await name.fill('')
    await settings.turnTo('Diagnostics')
    await expect(settings.button('Copy diagnostics')).toBeVisible()
    await expect(settings.question).toHaveCount(0)

    await settings.turnTo('MCP')
    await settings.draftConnection({ name: 'Saved connection', url: 'https://example.com/mcp' })
    await settings.button('Save').click()
    await expect(settings.window.getByRole('button', { name: /Saved connection/ })).toBeVisible()
  })
})
