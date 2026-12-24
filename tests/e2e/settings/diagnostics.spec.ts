import { readFile } from 'node:fs/promises'

import type { Page } from '@playwright/test'
import * as v from 'valibot'

import { expect, test as base } from '#tests/helpers/chat/fixture'
import type { ChatHarness } from '#tests/helpers/chat/harness'
import { EditorSession } from '#tests/helpers/editor/session'
import { SettingsDesk, test as fresh } from '#tests/helpers/editor/settings'

const test = base.extend<{ settings: SettingsDesk }>({
  settings: async ({ page }, use) => use(new SettingsDesk(new EditorSession(page)))
})

/** What these tests read of a report, whether it was copied or saved as a file. */
const Report = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    environment: v.object({ app: v.string(), shell: v.string() }),
    events: v.array(
      v.object({
        name: v.string(),
        attributes: v.record(v.string(), v.unknown()),
        runId: v.optional(v.string()),
        sessionId: v.optional(v.string())
      })
    )
  })
)

test.describe('the diagnostics report', () => {
  test('ties the answers of a conversation together without what was said', async ({
    configuredChat: chat,
    settings
  }) => {
    const said = ['Private conversation content', 'A second request']
    await ask(chat, `${said[0]} must not enter diagnostics`, 1)
    await ask(chat, `${said[1]} in the same conversation`, 2)
    await settings.open('Diagnostics')

    const text = await copyReport(settings)
    for (const words of said) expect(text).not.toContain(words)
    const { environment, events } = v.parse(Report, text)
    expect(environment.shell).toBe('browser')
    const answers = events.filter(({ name }) => name === 'chat.completed')
    expect(answers).toHaveLength(2)
    const sessions = new Set(answers.map(({ sessionId }) => sessionId))
    const runs = new Set(answers.map(({ runId }) => runId))
    expect(sessions.size).toBe(1)
    expect(runs.size).toBe(2)
    expect([...sessions, ...runs]).not.toContain(undefined)
  })

  test('is saved as a file', async ({ configuredChat: chat, page, settings }) => {
    // A browser that cannot ask where to save downloads the file.
    await page.evaluate(() => Reflect.deleteProperty(window, 'showSaveFilePicker'))
    await ask(chat, 'A request to record', 1)
    await settings.open('Diagnostics')

    const download = page.waitForEvent('download')
    await settings.button('Save diagnostics…').click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/\.json$/)
    const report = v.parse(Report, await readFile(await file.path(), 'utf8'))
    expect(report.environment.shell).toBe('browser')
    expect(report.events.map(({ name }) => name)).toContain('chat.completed')
  })

  test('lists a crash with where it came from, apart from what went well', async ({
    configuredChat: chat,
    page,
    settings
  }) => {
    const crash = 'Attempting to define property on object that is not extensible.'
    const events = page.locator('[data-slot="diagnostics-events"]')
    const failed = events.getByRole('button', { name: /Error: TypeError/ })
    const answered = events.getByRole('button', { name: /AI chat completed/ })
    await ask(chat, 'A request that records info events', 1)
    await crashLater(page, crash)
    await settings.open('Diagnostics')

    // What happened before Settings opened counts too.
    await expect(page.getByText(/^[1-9]\d* events, /)).toBeVisible()
    await expect(failed).toContainText(crash)
    await failed.click()
    await expect(events.locator('pre')).toContainText('TypeError')

    await expect(answered).toBeVisible()
    await events.getByRole('button', { name: 'Errors and warnings' }).click()
    await expect(answered).toHaveCount(0)
    await expect(failed).toBeVisible()

    const report = v.parse(Report, await copyReport(settings))
    const recorded = report.events.find(({ name }) => name === 'runtime.error')?.attributes
    expect(recorded).toMatchObject({
      source: 'window',
      errorName: 'TypeError',
      stack: expect.stringContaining('TypeError')
    })
  })
})

fresh('how many events are kept is one of a few, or a number in range', async ({ settings }) => {
  const name = 'Diagnostics retention'
  const row = settings.setting(name)
  const kept = row.getByRole('combobox', { name })
  const typed = row.getByRole('spinbutton', { name })
  const enter = async (count: string, accepted: boolean) => {
    await typed.fill(count)
    await typed.press('Enter')
    await expect(typed).toHaveAttribute('aria-invalid', String(!accepted))
  }
  await settings.open('Diagnostics')
  await expect(row).toContainText('How many recent events this device keeps at most.')
  await expect(kept).toHaveText('500')

  await settings.pick(kept, 'Custom…')
  await enter('10', false)
  await expect(typed).toHaveAccessibleDescription(/Pick a whole number between 50 and 20000/)
  await enter('750', true)
  await settings.comeBack('Diagnostics')
  await expect(kept).toHaveText('Custom…')
  await expect(typed).toHaveValue('750')

  await settings.pick(kept, '1000')
  await expect(kept).toHaveText('1000')
  await settings.comeBack('Diagnostics')
  await expect(kept).toHaveText('1000')
  await expect(typed).toHaveCount(0)
})

/** Asks the agent something and waits for its answer, the `nth` of the conversation. */
async function ask(chat: ChatHarness, words: string, nth: number): Promise<void> {
  await chat.submit(words)
  await expect(chat.page.getByTestId('chat-message-assistant')).toHaveCount(nth)
  await expect(chat.input).toBeEnabled()
}

/** Throws in the app, outside of anything that would catch it. */
function crashLater(page: Page, message: string): Promise<void> {
  return page.evaluate((words) => {
    setTimeout(() => {
      throw new TypeError(words)
    })
  }, message)
}

async function copyReport(settings: SettingsDesk): Promise<string> {
  const { page } = settings
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await settings.button('Copy diagnostics').click()
  // The clipboard outlives a test's page, so it is read once this copy is done.
  await expect(
    page.getByText('The diagnostics are on your clipboard.', { exact: true })
  ).toBeVisible()
  return page.evaluate(() => navigator.clipboard.readText())
}
