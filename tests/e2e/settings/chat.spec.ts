import { expect, test } from '#tests/helpers/editor/settings'

const LIMIT = 'Maximum steps per message'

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
  await expect(row).toContainText('For built-in AI only')
  await expect(limit).toHaveText('50')
  await expect(typed).toHaveCount(0)

  await choose('Custom')
  for (const refused of ['', '0', '1.5', '1001']) {
    await enter(refused)
    await expect(typed).toHaveAttribute('aria-invalid', 'true')
    await expect(typed).toHaveAccessibleDescription(/Enter a whole number from 1 to 1000/)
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
