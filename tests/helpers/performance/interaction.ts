import type { Page } from '@playwright/test'

import { editorStore } from '../editor/store'

/**
 * Counts what `run` costs: how often layers are edited through the editor and through the
 * document, all of them or only `selectedId`, and how often the canvas is asked to draw again.
 */
export async function measureInteraction(
  page: Page,
  run: () => Promise<void>,
  selectedId?: string
) {
  const store = await editorStore(page)
  const meter = await store.evaluateHandle((editor, only) => {
    const counts = { storeUpdateCount: 0, graphUpdateCount: 0, repaintCount: 0 }
    const { graph } = editor
    const [editorUpdate, graphUpdate] = [editor.updateNode, graph.updateNode]
    const counted = (id: string) => Number(!only || id === only)
    editor.updateNode = (...edit) => {
      counts.storeUpdateCount += counted(edit[0])
      return editorUpdate.apply(editor, edit)
    }
    graph.updateNode = (...edit) => {
      counts.graphUpdateCount += counted(edit[0])
      return graphUpdate.apply(graph, edit)
    }
    const stopListening = editor.onEditorEvent('repaint:requested', () => {
      counts.repaintCount += 1
    })
    const remove = () => {
      stopListening()
      Object.assign(editor, { updateNode: editorUpdate })
      Object.assign(graph, { updateNode: graphUpdate })
    }
    return { counts, remove }
  }, selectedId)
  try {
    await run()
    return await meter.evaluate(({ counts }) => ({ ...counts }))
  } finally {
    await meter.evaluate(({ remove }) => remove())
    await meter.dispose()
  }
}
