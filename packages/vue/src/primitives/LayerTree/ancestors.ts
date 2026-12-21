import type { Editor } from '@kalka/core/editor'

/** The layers around a layer on the current page, from the closest one out. */
export function* ancestorIds(editor: Editor, id: string): Generator<string> {
  let parentId = editor.graph.getNode(id)?.parentId
  while (parentId && parentId !== editor.state.currentPageId) {
    yield parentId
    parentId = editor.graph.getNode(parentId)?.parentId
  }
}
