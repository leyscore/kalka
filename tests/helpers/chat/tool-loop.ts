import type { Page } from '@playwright/test'

import type * as ScriptedModel from './scripted-model'

/**
 * Has the app's own tool loop answer the chat, on a script instead of a model: its tools run, the
 * document changes and the conversation is saved, as with a real one. Each request draws a frame
 * named `Card` and gets "Done". `data-last-model-request` on the page's root holds the request.
 */
export async function injectToolLoopTransport(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const path = '/tests/helpers/chat/scripted-model.ts'
    const { runToolLoopOnScript }: typeof ScriptedModel = await import(path)
    runToolLoopOnScript()
  })
}
