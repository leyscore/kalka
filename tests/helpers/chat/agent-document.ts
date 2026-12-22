import { spyOn } from 'bun:test'

import type { ToolExecutionOptions } from 'ai'
import { toRaw } from 'vue'

import { FigmaAPI } from '@kalka/core/figma-api'

import { createAITools } from '@/app/ai/tools'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import * as figmaFactory from '@/app/automation/bridge/figma-factory'
import { createEditorStore } from '@/app/editor/session/create'
import { appPreferences } from '@/app/settings/preferences/store'

import { expectDefined } from '#tests/helpers/assert'

/**
 * An untitled document an agent works on, with no window around it: tools get the page they are
 * to edit, but no viewport or renderer, and every page counts as painted once it is asked for.
 * `close` also puts back the settings a test changed.
 */
export function openAgentDocument() {
  const settings = structuredClone(toRaw(appPreferences.value))
  const offered = aiToolOverrides.value
  const store = createEditorStore()
  store.preparationController.acknowledgePresentation(Number.MAX_SAFE_INTEGER)
  const factory = spyOn(figmaFactory, 'makeFigmaFromStore').mockImplementation(
    ({ graph, state }, pageId = state.currentPageId) => {
      const figma = new FigmaAPI(graph)
      figma.currentPage = figma.wrapNode(pageId)
      return figma
    }
  )

  return {
    store,

    /** Runs one tool as the model would, outside any reply. */
    async runTool(name: string, input: object, toolCallId = name): Promise<unknown> {
      const options: ToolExecutionOptions<unknown> = { toolCallId, messages: [], context: null }
      const execute = expectDefined(createAITools(store)[name]?.execute, `the ${name} tool`)
      return execute(input, options)
    },

    close(): void {
      appPreferences.value = settings
      aiToolOverrides.value = offered
      factory.mockRestore()
      store.dispose()
    }
  }
}

export type AgentDocument = ReturnType<typeof openAgentDocument>
