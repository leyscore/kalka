import type { Page } from '@playwright/test'

import { startAgent } from '#tests/helpers/collab/agent'
import { expect, test, type Visitor } from '#tests/helpers/editor/room'

test.describe.configure({ timeout: 90_000 })

/** The banner that names who is followed. */
const followed = ({ page }: Visitor) => page.getByTestId('follow-frame')

test('the agent of a guest shows on their avatar, and is followed until Escape', async ({
  company
}) => {
  const { host, guest } = await company.pair()
  await host.page.evaluate(() => void window.kalka?.getStore?.()?.graph.addPage('Checkout'))
  await expect.poll(() => pageNames(guest)).toContain('Checkout')
  const agent = await startAgent(guest.page, 'Checkout', 300, 200)

  // The avatar counts the guest's agents. Pointed at, it names them and says what they do.
  const avatar = host.page.getByTestId('collab-peer-avatar')
  const card = host.page.getByTestId('collab-peer-card')
  await expect(avatar).toContainText('1')
  await avatar.hover()
  await expect(card.getByText(agent.name)).toBeVisible()
  await expect(card.getByText('Editing · Checkout')).toBeVisible()

  await card.getByRole('button', { name: `Follow ${agent.name}` }).click()
  await expect(followed(host)).toContainText(`Following ${agent.name}`)
  await expect.poll(() => openPage(host)).toBe('Checkout')

  await host.editor.press('Escape')
  await expect(followed(host)).toHaveCount(0)
})

test('a program that edits through MCP shows as an agent where it works, for everyone', async ({
  company
}) => {
  const { host, guest } = await company.pair()
  const card = await host.add('Card')
  const program = { session: 'session-1', kind: 'mcp', client: 'claude-code' }
  await tell(host.page, 'tool', {
    name: 'rename_node',
    args: { id: card, name: 'Checkout card' },
    agent: program
  })
  await host.expectLayer(card, 'Checkout card')

  // It marks the layer it works on, with its name right after the dashed outline. No cursor moves.
  const mark = host.page.getByTestId('svg-overlay').locator('polygon[stroke-dasharray]')
  await expect(mark).toHaveCount(1)
  const name = (await mark.locator('xpath=following-sibling::*[2]').textContent()) ?? ''
  expect(name).not.toBe('')
  const cursors = await host.page.evaluate(
    () => window.kalka?.getStore?.()?.state.presenceCursors.map(({ kind }) => kind) ?? []
  )
  expect(cursors).not.toContain('agent')
  // The view of whoever started it follows quietly.
  await expect(followed(host)).toHaveCount(0)

  // Followed on purpose, from one's own avatar, it says so.
  const follow = async () => {
    await host.page.getByTestId('collab-local-avatar').click()
    const agents = host.page.getByTestId('collab-self-menu')
    await expect(agents.getByText(name)).toBeVisible()
    await agents.getByRole('button', { name: `Follow ${name}` }).click()
    await expect(followed(host)).toContainText(`Following ${name}`)
  }
  await follow()
  await followed(host).getByRole('button', { name: 'Stop following' }).click()
  await expect(followed(host)).toHaveCount(0)
  await follow()
  await expect(guest.page.getByTestId('collab-peer-avatar')).toContainText('1')

  // It goes when its program does.
  await tell(host.page, 'agent_session_closed', { session: program.session })
  await expect(followed(host)).toHaveCount(0)
})

async function pageNames({ editor }: Visitor): Promise<string[]> {
  return (await editor.pages()).map(({ name }) => name)
}

async function openPage({ editor }: Visitor): Promise<string | undefined> {
  return (await editor.pages()).find(({ open }) => open)?.name
}

/** Hands the app what the MCP server would send it. */
async function tell(page: Page, command: string, message: Record<string, unknown>): Promise<void> {
  await page.evaluate(([name, sent]) => window.kalka?.test?.automation?.(name, sent), [
    command,
    message
  ] as const)
}
