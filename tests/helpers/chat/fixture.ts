import { test as base } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

import { routeModelCatalog } from './catalog'
import { ChatHarness } from './harness'
import { injectMockChatTransport } from './transport'
import { routeVisionModel } from './vision'

export { expect } from '@playwright/test'

/**
 * Tests of the chat, answered by a script and never by the network. `chat` is the app as it opens
 * the first time; `configuredChat` has a model set up.
 */
export const test = base.extend<Record<'chat' | 'configuredChat', ChatHarness>>({
  chat: async ({ page }, use) => {
    await Promise.all([routeModelCatalog(page), routeVisionModel(page)])
    await page.addInitScript(() => {
      // Only the app: the frames that draw artboards are sandboxed and have no storage.
      if (window.top !== window) return
      // The offer of reference libraries would lie over the canvas.
      // oxlint-disable-next-line kalka/no-direct-storage-access -- Seeds the page's own storage before the app loads.
      localStorage.setItem('kalka:reference-libraries-dismissed', 'true')
    })
    const chat = new ChatHarness(page)
    await chat.open()
    await new CanvasHelper(page).waitForInit()
    await injectMockChatTransport(page)
    await use(chat)
  },
  configuredChat: async ({ chat }, use) => {
    await chat.configureOpenRouter('sk-or-test-key-12345')
    await use(chat)
  }
})
