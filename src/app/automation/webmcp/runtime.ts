import { once } from 'es-toolkit/function'

import type { ToolDef } from '@kalka/core/tools'

import { resolveAutomationTarget } from '@/app/automation/bridge/target'
import type { EditorStore } from '@/app/editor/active-store'
import { getTabById } from '@/app/tabs'

import { webmcpMode } from './preferences'
import type { WebMCPExecutionTarget } from './registration'
import { createWebMCPRuntimeService } from './service'

const service = createWebMCPRuntimeService()
export const webmcpRuntime = service.state

/** What runs a tool, loaded with the first call: most browsers never make one. */
const loadToolCode = once(async () => {
  const [figma, tools, editor] = await Promise.all([
    import('@/app/automation/bridge/figma-factory'),
    import('@/app/automation/bridge/tool-handlers'),
    import('@/app/automation/execution/editor')
  ])
  const { makeFigmaFromStore } = figma
  const read = tools.createAutomationToolHandler(makeFigmaFromStore)
  return { makeFigmaFromStore, read, edit: editor.executeAtomicEditorTool }
})

/** The document in front as the target of one call, which it stays for even when tabs change. */
function frontDocument(getStore: () => EditorStore): WebMCPExecutionTarget {
  const target = resolveAutomationTarget(getStore())
  const { store, pageId, documentId } = target
  const isLive = () => getTabById(documentId)?.store === store
  if (getTabById(documentId)?.kind !== 'document') {
    throw new Error('Open a document before using WebMCP tools')
  }

  async function run(def: ToolDef, args: Record<string, unknown>, signal: AbortSignal) {
    const code = await loadToolCode()
    if (!def.mutates) {
      signal.throwIfAborted()
      return code.read(target, { name: def.name, args })
    }
    if (def.requiresCanvasKit !== false) await store.loadCanvasKit()
    signal.throwIfAborted()
    const figma = code.makeFigmaFromStore(store, pageId)
    return code.edit(store, figma, def, args, { signal, isLive, label: 'WebMCP' })
  }
  return {
    async execute(def, args, signal) {
      signal.throwIfAborted()
      return { ok: true, result: await run(def, args, signal) }
    }
  }
}

/** Gives the browser's own agent the tools an MCP client has, on the document in front. */
export function startWebMCP(getStore: () => EditorStore): () => void {
  const host = typeof document === 'undefined' ? undefined : document.modelContext
  return service.start(host, webmcpMode, () => frontDocument(getStore))
}
