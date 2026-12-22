import { expect, test, type Locator } from '@playwright/test'

import { ChatHarness } from '#tests/helpers/chat/harness'
import { DesignPanel } from '#tests/helpers/editor/design-panel'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/')

test.skip(({ browserName }) => browserName !== 'webkit', 'Safari alone lost these clicks')

/** Rests on a button until it says what it does, then clicks it through its tooltip. */
async function readThenClick(button: Locator, says: string) {
  await button.hover()
  await expect(editor.page.getByRole('tooltip').filter({ hasText: says })).toBeVisible()
  await button.click()
}

test('a button that shows its tooltip still takes the click', async () => {
  const panel = new DesignPanel(editor)
  await editor.draw('r', 180, 180, 80, 80)
  for (const [section, list, says] of [
    ['Stroke', 'strokes', 'Add stroke'],
    ['Effects', 'effects', 'Add effect']
  ] as const) {
    await readThenClick(panel.section(section).getByRole('button', { name: says }), says)
    await expect(panel.rows(list)).toHaveCount(1)
  }

  const chat = new ChatHarness(editor.page)
  await chat.configureOpenRouter('test-key')
  const access = editor.page.getByTestId('chat-access-trigger')
  await readThenClick(access, 'What the agent does without asking')
  await editor.page.getByTestId('chat-agent-settings').click()
  await expect(editor.page.getByTestId('app-settings-back')).toBeVisible()
})
