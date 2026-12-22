import { expect, test } from 'bun:test'

import { MemoryLibraryCatalog, validateLibraryRevision } from '@kalka/core/library'
import { SceneGraph } from '@kalka/scene-graph'

import { createEditorStore } from '@/app/editor/session'
import { LibraryService } from '@/app/libraries/service'

const details = { libraryId: 'kit', name: 'Kit' }

/** An editor whose document holds a Button in a frame, published with everything selected. */
async function published() {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const frame = graph.createNode('FRAME', page.id, { name: 'Controls', width: 200, height: 200 })
  const button = graph.createNode('COMPONENT', frame.id, { name: 'Button' })
  const editor = createEditorStore(graph)
  const service = new LibraryService(new MemoryLibraryCatalog())
  await service.publishSelected(editor, { ...details, selectedAssetKeys: new Set([button.id]) })
  return { editor, service, page, frame }
}

test('a component added since the last publication can be published', async () => {
  const { editor, service, page } = await published()
  editor.graph.createNode('COMPONENT', page.id, { name: 'Tooltip' })
  const { changes } = await service.discoverPublicationChanges(editor)
  expect(changes.map((change) => `${change.kind}:${change.asset.key}`)).toEqual(['added:tooltip'])
  const revision = await service.publishSelected(editor, {
    ...details,
    selectedAssetKeys: new Set(['tooltip'])
  })
  expect(revision.manifest.assets.map((asset) => asset.key).sort()).toEqual(['button', 'tooltip'])
})

test('the copy in a duplicated frame is another asset, and the first keeps its key', async () => {
  const { editor, service, frame } = await published()
  editor.select([frame.id])
  editor.duplicateSelected()
  const { changes } = await service.discoverPublicationChanges(editor)
  expect(changes.map((change) => `${change.kind}:${change.asset.key}`)).toEqual(['added:button-2'])
  const revision = await service.publishSelected(editor, {
    ...details,
    selectedAssetKeys: new Set(['button-2'])
  })
  await validateLibraryRevision(revision)
  expect(revision.manifest.assets.map((asset) => asset.key).sort()).toEqual(['button', 'button-2'])
})
