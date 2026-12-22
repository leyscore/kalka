import { expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { SceneGraph } from '@kalka/scene-graph'

import { applyImportedDocument } from '@/app/document/io/imported-document'
import { createEditorPreparationController } from '@/app/editor/preparation/controller'
import { createInitialAppEditorState } from '@/app/editor/session/types'

function setup() {
  const imported = new SceneGraph()
  const [page] = imported.getPages()
  const layer = imported.createNode('RECTANGLE', page.id, { name: 'From the file' })
  const editor = createEditor()
  const before = editor.graph
  const drawn = editor.createShape('RECTANGLE', 0, 0, 10, 10)
  editor.select([drawn])
  return { editor, before, imported, page, layer }
}

test('the document read takes the place of the one shown, with no history or selection left', async () => {
  const { editor, imported, page, layer } = setup()
  await applyImportedDocument(editor, imported)
  expect(editor.graph).toBe(imported)
  expect(editor.state.currentPageId).toBe(page.id)
  expect(editor.graph.getNode(layer.id)?.name).toBe('From the file')
  expect(editor.state.selectedIds.size).toBe(0)
  expect(editor.undo.canUndo).toBe(false)
  editor.dispose()
})

test('a load cancelled while its page is prepared leaves the document shown as it was', async () => {
  const { editor, before, imported } = setup()
  const loads = createEditorPreparationController(createInitialAppEditorState(before.rootId))
  const load = loads.begin({ kind: 'document-open' })
  load.cancel()
  const applying = applyImportedDocument(editor, imported, load)
  await expect(applying).rejects.toHaveProperty('name', 'AbortError')
  expect(editor.graph).toBe(before)
  expect(editor.state.selectedIds.size).toBe(1)
  expect(editor.undo.canUndo).toBe(true)
  editor.dispose()
})
