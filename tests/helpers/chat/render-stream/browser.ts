import { createToolLoopTransport } from '@/app/ai/chat/tool-loop'

import { createRenderStreamModel, type RenderStreamScenario } from './model'

/** Has a scripted model draw in the open document. It runs in the browser: `installRenderStream`. */
export function installBrowserRenderStream(scenario: RenderStreamScenario) {
  const { getStore, setChatTransport } = window.kalka ?? {}
  const store = getStore?.()
  if (!store || !setChatTransport) throw new Error('The chat does not take another model here')
  const { model, ...controls } = createRenderStreamModel(scenario)
  const connection = { providerID: 'openrouter', effectiveModelID: 'streaming-jsx' } as const
  setChatTransport(() =>
    createToolLoopTransport({
      ...connection,
      store,
      model,
      maxOutputTokens: 4096,
      thinkingLevel: () => 'default'
    })
  )
  return controls
}
