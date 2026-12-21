import type { Page } from '@playwright/test'

import { expect, test } from '#tests/helpers/chat/fixture'

/**
 * A scripted agent that asks two questions with a recommended answer, then writes two screens
 * side by side and finishes.
 */
async function injectScriptedAgent(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const transportsPath = '/src/app/ai/chat/transports.ts'
    const { createToolLoopTransport } = await import(transportsPath)
    const api = window.kalka
    const store = api?.getStore?.()
    if (!api?.setChatTransport || !store) throw new Error('no transport')
    const usage = {
      inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: 1, text: 1, reasoning: undefined }
    }
    let calls = 0
    const call = (toolName: string, input: unknown) => ({
      type: 'tool-call',
      toolCallId: `call-${++calls}`,
      toolName,
      input: JSON.stringify(input)
    })
    const page = (name: string, accent: string) =>
      `<div id="${name}" aria-label="${name}" style="width:1200px;height:760px;background:#fbf7f1;display:flex;flex-direction:column;gap:24px;padding:64px;font-family:Inter"><h1 style="font-size:64px;color:#2b1d14;margin:0">${name}</h1><p style="font-size:22px;color:#6b5a4c;margin:0">Roasted every morning.</p><div style="width:220px;height:56px;border-radius:28px;background:${accent}"></div></div>`
    const model = {
      specificationVersion: 'v4',
      provider: 'scripted',
      modelId: 'scripted',
      supportedUrls: {},
      doGenerate() {
        throw new Error('stream only')
      },
      async doStream({ prompt }: { prompt: { role: string }[] }) {
        const answered = prompt.filter((message) => message.role === 'tool').length
        const id = `t-${calls}`
        let chunks: unknown[]
        if (answered === 0) {
          chunks = [
            call('ask_user', {
              questions: [
                {
                  question: 'What is the business?',
                  options: ['A coffee roaster', 'A bakery', 'A neighbourhood café'],
                  recommended: 'A coffee roaster'
                },
                {
                  question: 'Which colours?',
                  options: ['Logo colours', 'Black and white', 'Warm cream and brown'],
                  recommended: 'Warm cream and brown'
                }
              ]
            })
          ]
        } else if (answered === 1) {
          chunks = [
            call('set_status', { text: 'Composing the home page' }),
            call('write_html', { html: page('Home', '#c2410c'), x: 0, y: 0 }),
            call('write_html', { html: page('Pricing', '#1d4ed8'), x: 1320, y: 0 })
          ]
        } else {
          chunks = [
            { type: 'text-start', id },
            { type: 'text-delta', id, delta: 'Done.' },
            { type: 'text-end', id }
          ]
        }
        const finishReason = answered < 2 ? 'tool-calls' : 'stop'
        const all = [
          { type: 'stream-start', warnings: [] },
          ...chunks,
          { type: 'finish', finishReason: { unified: finishReason, raw: undefined }, usage }
        ]
        return {
          stream: new ReadableStream({
            start(controller) {
              for (const chunk of all) controller.enqueue(chunk)
              controller.close()
            }
          })
        }
      }
    }
    api.setChatTransport(() =>
      createToolLoopTransport({
        store,
        providerID: 'openai',
        model,
        effectiveModelID: 'scripted',
        maxOutputTokens: 1000,
        thinkingLevel: () => 'default'
      })
    )
  })
}

test('agents leave a recommended answer, a queue of what waits, and finished screens to review', async ({
  page,
  configuredChat: chat
}) => {
  test.setTimeout(60_000)
  await injectScriptedAgent(page)
  await chat.submit('A page for my coffee roaster')

  await expect(page.getByTestId('agent-questions')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('agent-inbox')).toHaveText('1 to answer')
  await page.getByTestId('agent-inbox').click()
  await expect(page.getByTestId('agent-inbox-list')).toContainText('What is the business?')
  await page.keyboard.press('Escape')

  // The recommended answer comes first, marked, and agreeing with it takes one click.
  const recommended = page.locator('[data-recommended]')
  await expect(page.getByTestId('agent-question-option').first()).toHaveAttribute(
    'data-recommended'
  )
  await expect(recommended).toContainText('A coffee roaster')
  await recommended.click()
  await expect(recommended).toContainText('Warm cream and brown')
  await recommended.click()
  await page.getByTestId('agent-questions-next').click()

  // Once the agent rests, each screen it wrote carries its tag and waits to be reviewed.
  const badges = page.locator('[data-slot="agent-done-badge"]')
  await expect(badges).toHaveCount(2, { timeout: 30_000 })
  await expect(page.getByTestId('agent-inbox')).toHaveText('2 to review')

  // Clicking a tag selects its screen, which reviews it.
  await badges.first().click()
  await expect(badges).toHaveCount(1)
  await expect(page.getByTestId('agent-inbox')).toHaveText('1 to review')

  // Reviewing from the list selects the rest, and the queue goes away.
  await page.getByTestId('agent-inbox').click()
  await page.locator('[data-slot="agent-inbox-finished"]').click()
  await expect(badges).toHaveCount(0)
  await expect(page.getByTestId('agent-inbox')).toHaveCount(0)
})
