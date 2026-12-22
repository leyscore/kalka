import { expect, test, type Page } from '@playwright/test'

import { EditorSession } from '#tests/helpers/editor/session'
import {
  installTauriClipboardMock,
  type TauriClipboardMock
} from '#tests/helpers/tauri/clipboard-mock'

const BLOCKED = 'Clipboard access is blocked in this browser context'

let editor: EditorSession
let clipboard: TauriClipboardMock

/** The desktop app on a new design, with one rectangle drawn and selected. */
test.beforeEach(async ({ page }) => {
  clipboard = await installTauriClipboardMock(page)
  editor = new EditorSession(page)
  await page.goto('/')
  await page.getByTestId('home-new-document').click()
  await editor.canvas.waitForInit()
  // A new design first asks what the agent should make; these stories draw by hand.
  await page.locator('[data-slot="new-document-prompt-blank"]').click()
  await editor.draw('r', 160, 160, 96, 72)
})

test.afterEach(async ({ page }) => {
  await expect(page.getByText(BLOCKED)).toHaveCount(0)
  editor.expectNoCrash()
})

/**
 * Sends the event the Edit menu of the desktop app causes. It carries no clipboard data, so what
 * the app copies can only travel through the main process.
 */
function menuCommand(page: Page, type: 'copy' | 'cut' | 'paste', on?: string) {
  return page.evaluate(
    ([name, selector]) => {
      const target = selector ? document.querySelector(selector) : window
      if (!target) throw new Error(`Nothing on the page matches ${selector}`)
      target.dispatchEvent(new ClipboardEvent(name, { bubbles: true, cancelable: true }))
    },
    [type, on] as const
  )
}

/** What the clipboard holds and what was asked of it. The app makes other calls, as to save. */
function clipboardState() {
  const { html, text, writes } = clipboard.snapshot()
  const calls = writes.map(({ cmd }) => cmd).filter((cmd) => cmd.startsWith('clipboard.'))
  return { html, text, calls }
}

const triedToWrite = () => clipboardState().calls.includes('clipboard.writeHtml')

test('Tauri copy writes selected design HTML without requiring ClipboardEvent.clipboardData', async ({
  page
}) => {
  await menuCommand(page, 'copy')

  await expect.poll(() => clipboard.snapshot().text).toBe('Rectangle 1')
  expect(clipboard.snapshot().html).toContain('(figma)')
  expect(triedToWrite()).toBe(true)
  expect(await editor.layers()).toHaveLength(1)
})

test('Tauri paste restores copied design data from plugin clipboard text', async ({ page }) => {
  await menuCommand(page, 'copy')
  await expect.poll(() => clipboard.snapshot().text).toBe('Rectangle 1')
  await editor.press('Delete')
  await expect.poll(() => editor.layers()).toEqual([])

  await menuCommand(page, 'paste')
  await expect.poll(async () => (await editor.layers()).length).toBe(1)
  expect(await editor.selected()).toMatchObject({ name: 'Rectangle 1', type: 'RECTANGLE' })
})

test('Tauri cut writes design data and deletes the selection', async ({ page }) => {
  await menuCommand(page, 'cut')

  await expect.poll(() => editor.layers()).toEqual([])
  expect(clipboard.snapshot()).toMatchObject({
    html: expect.stringContaining('(figma)'),
    text: 'Rectangle 1'
  })
})

test('Tauri cut keeps the selection when the clipboard write fails', async ({ page }) => {
  const drawn = await editor.selected()
  clipboard.rejectHTMLWrites()
  await menuCommand(page, 'cut')

  await expect.poll(triedToWrite).toBe(true)
  await editor.canvas.waitForRender()
  expect(clipboard.snapshot()).toMatchObject({ html: '', text: '' })
  expect((await editor.selected()).id).toBe(drawn.id)
})

test('Tauri clipboard events from editable fields keep native text behavior', async ({ page }) => {
  const untouched = clipboardState()
  await page.evaluate(() => {
    const line = document.createElement('input')
    line.id = 'a-line'
    const lines = document.createElement('textarea')
    lines.id = 'some-lines'
    const rich = document.createElement('div')
    rich.contentEditable = 'true'
    rich.append(Object.assign(document.createElement('span'), { id: 'rich-words' }))
    document.body.append(line, lines, rich)
  })
  for (const [command, field] of [
    ['copy', '#a-line'],
    ['copy', '#some-lines'],
    ['cut', '#rich-words'],
    ['paste', '#rich-words']
  ] as const) {
    await menuCommand(page, command, field)
    expect(clipboardState(), `${command} in ${field}`).toEqual(untouched)
  }
  expect(await editor.layers()).toHaveLength(1)
})

test('Tauri copy preserves selected document text instead of copying canvas layers', async ({
  page
}) => {
  const untouched = clipboardState()
  const marked = await page.evaluate(() => {
    const answer = document.createElement('div')
    Object.assign(answer, {
      id: 'answer',
      className: 'select-text',
      textContent: 'Assistant response'
    })
    document.body.append(answer)
    getSelection()?.selectAllChildren(answer)
    return getSelection()?.toString()
  })
  expect(marked).toBe('Assistant response')
  await menuCommand(page, 'copy', '#answer')

  expect(clipboardState()).toEqual(untouched)
  expect(await editor.selection()).toHaveLength(1)
})

test('Tauri context-menu copy uses plugin clipboard fallback instead of blocked browser command', async ({
  page
}) => {
  await editor.click(190, 190, 'right')
  await page.getByTestId('context-copy').click()

  await expect.poll(() => clipboard.snapshot().text).toBe('Rectangle 1')
  expect(triedToWrite()).toBe(true)
})
