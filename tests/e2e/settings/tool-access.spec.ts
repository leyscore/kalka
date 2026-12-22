import { expect, test } from '#tests/helpers/editor/settings'

for (const width of [1280, 390]) {
  test(`the built-in AI and MCP each keep their own tools, at ${width}px`, async ({
    page,
    settings
  }) => {
    const search = page.getByRole('searchbox', { name: 'Search tools' })
    const tool = settings.toggle('create_slot')
    const openTools = async () => {
      await settings.open('Agent')
      await page.getByTestId('settings-agent-tools').click()
      await search.fill('create_slot')
    }
    /** Turns to the tools of one of the two, where the search stays as it was. */
    const show = async (who: 'Built-in AI' | 'Local MCP', on: boolean) => {
      await settings.button(who).click()
      await expect(search).toHaveValue('create_slot')
      await expect(tool).toBeChecked({ checked: on })
    }
    await page.setViewportSize({ width, height: 900 })

    await openTools()
    await expect(tool).not.toBeChecked()
    await tool.click()
    await show('Local MCP', true)
    await tool.click()
    await show('Built-in AI', true)

    await settings.reload()
    await openTools()
    await expect(tool).toBeChecked()
    await settings.button('Restore defaults').click()
    await expect(tool).not.toBeChecked()
    await show('Local MCP', false)
    await settings.button('Restore defaults').click()
    await expect(tool).toBeChecked()
  })
}
