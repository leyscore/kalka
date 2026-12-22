import { expect, test } from '#tests/helpers/editor/settings'

const LIMIT = 'Steps allowed per message'

test('the steps an agent may take are checked and kept, beside how its reasoning shows', async ({
  page,
  settings
}) => {
  const row = settings.setting(LIMIT)
  const limit = row.getByRole('combobox', { name: LIMIT })
  const typed = row.getByRole('spinbutton', { name: LIMIT })
  const reasoning = settings.choice('Reasoning display')
  // The open list can run past the window's edge, so its options are typed, not clicked.
  const choose = async (option: string) => {
    await limit.click()
    await page.keyboard.type(option)
    await settings.editor.press('Enter')
  }
  const enter = async (value: string) => {
    await typed.fill(value)
    await typed.press('Enter')
  }

  await settings.open('Agent')
  await expect(row).toContainText('How far built-in AI may go on one message')
  await expect(limit).toHaveText('50')
  await expect(typed).toHaveCount(0)

  await choose('Custom')
  for (const refused of ['', '0', '1.5', '1001']) {
    await enter(refused)
    await expect(typed).toHaveAttribute('aria-invalid', 'true')
    await expect(typed).toHaveAccessibleDescription(/Pick a whole number between 1 and 1000/)
  }
  await enter('137')
  await expect(typed).toHaveAttribute('aria-invalid', 'false')
  await settings.pick(reasoning, 'Expanded by default')

  await settings.comeBack('Agent')
  await expect(limit).toHaveText('Custom…')
  await expect(typed).toHaveValue('137')
  await expect(reasoning).toHaveText('Expanded by default')

  await choose('200')
  await expect(limit).toHaveText('200')
  await expect(typed).toHaveCount(0)
  await settings.comeBack('Agent')
  await expect(limit).toHaveText('200')
})

test('the number of agents at once and their model are kept', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await openChatSettings(page)
  const team = page.getByTestId('settings-agent-team')
  const count = team.getByRole('combobox', { name: 'Agents at the same time' })
  const model = team.getByRole('combobox', { name: 'Added agents' })
  await expect(count).toHaveText('3')
  await expect(model).toHaveText('Same as Design')

  await count.click()
  await page.getByRole('option', { name: '5', exact: true }).click()
  await reloadAndOpenChatSettings(page)
  await expect(count).toHaveText('5')
})
