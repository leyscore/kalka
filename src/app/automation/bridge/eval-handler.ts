import { compileScript } from '@kalka/core/tools'

import type { FigmaFactory } from '@/app/automation/bridge/figma-factory'
import type { AutomationTarget } from '@/app/automation/bridge/target'
import {
  automationUndoLabel,
  executeWithDocumentUndo,
  runAgentMutation
} from '@/app/automation/execution/editor'

/** Runs a script on a page; whatever it changes is one undo step. */
export const createAutomationEvalHandler =
  (makeFigma: FigmaFactory) =>
  async ({ store, pageId }: AutomationTarget, args: unknown): Promise<unknown> => {
    const { code } = args as { code?: string }
    if (!code) throw new Error('Missing "code" in args')
    // Scripts may group, flatten or export, which all need it.
    await store.loadCanvasKit()
    const figma = makeFigma(store, pageId)
    const script = compileScript(code)
    const edit = () => runAgentMutation(store, pageId, () => script(figma))
    const returned = await executeWithDocumentUndo(store, pageId, automationUndoLabel('eval'), edit)
    store.requestRender()
    return returned ?? null
  }
