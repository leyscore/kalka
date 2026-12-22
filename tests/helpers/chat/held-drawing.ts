import { expect, type JSHandle } from '@playwright/test'

import { AgentCanvas } from '#tests/helpers/chat/agent-canvas'
import type { ChatHarness } from '#tests/helpers/chat/harness'
import type { HeldScenario } from '#tests/helpers/chat/held-model'
import { agentsIn } from '#tests/helpers/chat/in-page'
import type { holdDrawing } from '#tests/helpers/chat/in-page/agents'

/** A drawing under way in the chat, which streams on as the test says. */
export class HeldDrawing {
  private constructor(
    private readonly chat: ChatHarness,
    private readonly stream: JSHandle<ReturnType<typeof holdDrawing>>
  ) {}

  /** Asks for a drawing, and resolves once its first piece shows on the canvas. */
  static async start(chat: ChatHarness, scenario: HeldScenario, request = 'Render a card') {
    const agents = await agentsIn(chat.page)
    const stream = await agents.evaluateHandle((agent, asked) => agent.holdDrawing(asked), scenario)
    const drawing = new HeldDrawing(chat, stream)
    await chat.submit(request)
    await expect.poll(() => drawing.requests()).toBe(1)
    await drawing.next()
    await expect.poll(() => new AgentCanvas(chat.page).preview()).not.toBe('')
    return drawing
  }

  /** How often the model was asked so far. */
  requests = () => this.stream.evaluate((stream) => stream.requests())
  /** Lets one more piece in. */
  next = () => this.stream.evaluate((stream) => stream.next())
  /** Lets the rest in, whatever comes of it. */
  finish = () => this.stream.evaluate((stream) => stream.finish())
  /** Breaks the connection off. */
  disconnect = () => this.stream.evaluate((stream) => stream.disconnect())

  /** Lets the rest in and waits until the tool ran and the agent said so. */
  async commit(): Promise<void> {
    await this.finish()
    await expect(this.chat.assistantMessage()).toContainText('Rendered.')
  }

  async dispose(): Promise<void> {
    await this.stream.evaluate((stream) => stream.leave())
    await this.stream.dispose()
  }
}
