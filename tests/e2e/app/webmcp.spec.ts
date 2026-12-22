import { expect, test, type CDPSession } from '@playwright/test'
import * as v from 'valibot'

import { openEditor } from '#tests/helpers/editor/session'
import { SettingsDesk } from '#tests/helpers/editor/settings'

const Answer = v.object({
  ok: v.literal(true),
  result: v.object({ id: v.string(), name: v.string() })
})

interface Reply {
  status: string
  output: unknown
}

/** An agent of the browser itself, which finds the tools a page offers and calls them. */
class BrowserAgent {
  /** The frame that offers each tool. */
  readonly tools = new Map<string, string>()
  private readonly replies = new Map<string, Reply>()

  constructor(private readonly session: CDPSession) {
    session.on('WebMCP.toolsAdded', ({ tools }) => {
      for (const { name, frameId } of tools) this.tools.set(name, frameId)
    })
    session.on('WebMCP.toolResponded', ({ invocationId, status, output }) => {
      this.replies.set(invocationId, { status, output })
    })
  }

  /** Calls a tool and returns how it ended. */
  async call(toolName: string, input: Record<string, string> = {}): Promise<Reply> {
    await expect.poll(() => [...this.tools.keys()]).toContain(toolName)
    const frameId = this.tools.get(toolName) ?? ''
    const { invocationId } = await this.session.send('WebMCP.invokeTool', {
      frameId,
      toolName,
      input
    })
    await expect.poll(() => this.replies.has(invocationId)).toBe(true)
    return this.replies.get(invocationId) ?? { status: 'Lost', output: null }
  }

  /** Reads a page or a layer with a tool. */
  async read(toolName: string, input?: Record<string, string>) {
    const { status, output } = await this.call(toolName, input)
    expect(status).toBe('Completed')
    return v.parse(Answer, typeof output === 'string' ? JSON.parse(output) : output).result
  }

  async rename(id: string, name: string): Promise<void> {
    expect((await this.call('update_node', { id, name })).status).toBe('Completed')
  }
}

test.use({
  launchOptions: { args: ['--enable-blink-features=WebMCP', '--enable-unsafe-swiftshader'] }
})

test('an agent of the browser gets tools once allowed, and its edits can be undone', async ({
  page,
  browserName
}) => {
  test.skip(browserName !== 'chromium', 'Only Chromium has WebMCP')
  const editor = await openEditor(page)
  const offered = await page.evaluate(() => Boolean(document.modelContext))
  test.skip(!offered, 'This browser has no document.modelContext')

  const session = await page.context().newCDPSession(page)
  const agent = new BrowserAgent(session)
  await session.send('WebMCP.enable')
  const settings = new SettingsDesk(editor)
  await settings.open('MCP')
  const access = settings.choice('Browser agent access')
  await expect(access).toHaveText('Off')
  expect(agent.tools.size).toBe(0)

  await settings.pick(access, 'Edit')
  await settings.leave()
  const first = await agent.read('get_current_page')
  // Neither running code nor writing files comes with leave to edit.
  expect([...agent.tools.keys()]).toContain('update_node')
  expect(agent.tools.has('eval')).toBe(false)
  expect(agent.tools.has('save_file')).toBe(false)

  await agent.rename(first.id, 'Renamed by an agent')
  await expect(page.getByRole('button', { name: 'Renamed by an agent', exact: true })).toBeVisible()
  await editor.press('Mod+z')
  expect(await agent.read('get_current_page')).toEqual(first)
  await editor.press('Mod+Shift+z')
  const renamed = { ...first, name: 'Renamed by an agent' }
  expect(await agent.read('get_current_page')).toEqual(renamed)

  // A call that names no layer changes nothing.
  expect((await agent.call('update_node', { name: 'Nobody' })).status).toBe('Error')
  expect(await agent.read('get_current_page')).toEqual(renamed)

  // An edit of another page is undone from where the person is, without taking them there.
  await page.getByRole('button', { name: 'Add page', exact: true }).click()
  const second = await agent.read('get_current_page')
  expect(second.id).not.toBe(first.id)
  await agent.rename(first.id, 'Renamed from afar')
  await editor.press('Mod+z')
  expect((await agent.read('get_current_page')).id).toBe(second.id)
  expect((await agent.read('get_node', { id: first.id })).name).toBe('Renamed by an agent')
  await session.detach()
})
