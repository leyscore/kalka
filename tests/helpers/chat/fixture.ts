import { test as base } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { AgentCanvas } from '#tests/helpers/chat/agent-canvas'
import { ChatHarness } from '#tests/helpers/chat/harness'
import { HeldDrawing } from '#tests/helpers/chat/held-drawing'
import type { HeldScenario } from '#tests/helpers/chat/held-model'
import { transportsIn } from '#tests/helpers/chat/in-page'
import { routeModelCatalog, routeVisionModel } from '#tests/helpers/chat/providers'

export { expect } from '@playwright/test'

interface ChatFixtures {
  /** The app with no model set up, and a provider that is only played. */
  chat: ChatHarness
  /** The same once a model is chosen, ready for a first message. */
  configuredChat: ChatHarness
  /** An empty page for the agent of `configuredChat` to draw on. */
  artboard: AgentCanvas
  /** Has that agent draw something, piece by piece. */
  draw: (scenario: HeldScenario, request?: string) => Promise<HeldDrawing>
}

export const test = base.extend<ChatFixtures>({
  async chat({ page }, use) {
    await Promise.all([routeModelCatalog(page), routeVisionModel(page)])
    // Otherwise the offer of reference libraries opens over the canvas these specs work on.
    await page.addInitScript(() => {
      // Artboards are sandboxed frames, which have no storage.
      if (window.top !== window) return
      // oxlint-disable-next-line kalka/no-direct-storage-access -- Seeds the page's own storage before the app loads.
      localStorage.setItem('kalka:reference-libraries-dismissed', 'true')
    })
    const chat = new ChatHarness(page)
    await chat.open()
    await new CanvasHelper(page).waitForInit()
    const transports = await transportsIn(page)
    await transports.evaluate((play) => play.standIn())
    await use(chat)
  },

  async configuredChat({ chat }, use) {
    await chat.configureOpenRouter('sk-or-test-key-12345')
    await use(chat)
  },

  async artboard({ configuredChat: { page } }, use) {
    const artboard = new AgentCanvas(page)
    await artboard.clear()
    await use(artboard)
  },

  async draw({ configuredChat }, use) {
    const drawings: HeldDrawing[] = []
    await use(async (scenario, request) => {
      const drawing = await HeldDrawing.start(configuredChat, scenario, request)
      drawings.push(drawing)
      return drawing
    })
    for (const drawing of drawings) await drawing.dispose()
  }
})
