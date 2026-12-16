import type { FigmaAPI } from '@kalka/core/figma-api'
import { compileScript } from '@kalka/core/tools'

import type { AutomationTarget } from '@/app/automation/bridge/target'
import {
  automationUndoLabel,
  executeWithDocumentUndo,
  runAgentMutation
} from '@/app/automation/execution/editor'

type FigmaFactory = (store: AutomationTarget['store'], pageId?: string) => FigmaAPI

export function createAutomationEvalHandler(makeFigma: FigmaFactory) {
  return async function handleEval(target: AutomationTarget, args: unknown): Promise<unknown> {
    const code = (args as { code?: string }).code
    if (!code) throw new Error('Missing "code" in args')
    await target.store.loadCanvasKit()
    const figma = makeFigma(target.store, target.pageId)
    const run = compileScript(code)
    const result = await executeWithDocumentUndo(
      target.store,
      target.pageId,
      automationUndoLabel('eval'),
      () => runAgentMutation(target.store, target.pageId, () => run(figma))
    )
    target.store.requestRender()
    return { ok: true, result: result ?? null }
  }
}
