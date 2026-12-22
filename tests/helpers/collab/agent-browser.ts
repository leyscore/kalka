import { getActiveEditorStore } from '@/app/editor/active-store'
import { addAgent } from '@/app/presence/registry'

/** Puts an agent at work at a point of a page. It runs in the browser: see `startAgent`. */
export function startTestAgent(pageName: string, x: number, y: number) {
  const store = getActiveEditorStore()
  const target = store.graph.getPages().find(({ name }) => name === pageName)
  if (!target) throw new Error(`The document has no page named ${pageName}`)
  const { id: pageId } = target
  const agent = addAgent(store, 'chat')
  agent.update({ cursor: { x, y, pageId }, status: 'editing' })
  return { pageId, name: agent.name }
}
