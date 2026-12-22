import { describe, expect, test } from 'bun:test'

import {
  materializeLibraryAsset,
  MemoryLibraryCatalog,
  readSourceLibraryPublication,
  validateLibraryRevision
} from '@kalka/core/library'
import type { SceneGraph } from '@kalka/scene-graph'

import { createEditorStore } from '@/app/editor/session'
import { LibraryService } from '@/app/libraries/service'

import { componentsOf, publishKit } from '#tests/helpers/library-kit'

/** Opens a document in an editor, with ways to publish it as the library `kit`. */
function open(graph: SceneGraph) {
  const editor = createEditorStore(graph)
  const service = new LibraryService(new MemoryLibraryCatalog())
  return {
    editor,
    service,
    async publish(...keys: string[]) {
      const selectedAssetKeys = new Set(keys)
      const details = { libraryId: 'kit', name: 'Kit', selectedAssetKeys }
      const revision = await service.publishSelected(editor, details)
      await validateLibraryRevision(revision)
      return revision.manifest.assets.map((asset) => asset.key).sort()
    },
    async changes() {
      const { changes } = await service.discoverPublicationChanges(editor)
      return changes.map(({ kind, asset }) => `${kind}:${asset.key}`)
    }
  }
}

describe('publishing a document as a library', () => {
  test('publishes what was picked, by key or by layer, and notes it in the document', async () => {
    const { editor, service, publish, changes } = open(
      componentsOf({ Button: 80, Card: 200, Menu: 90 })
    )
    const [button] = editor.graph.nodesOfType('COMPONENT')
    expect(await changes()).toEqual([])
    expect(await publish(button.id, 'card')).toEqual(['button', 'card'])
    const kit = service.summaries.value.find((item) => item.name === 'Kit')
    expect(readSourceLibraryPublication(editor.graph)).toEqual({
      libraryId: 'kit',
      name: 'Kit',
      revisionId: kit?.latestRevisionId ?? '',
      catalogSource: 'local'
    })
    expect(await changes()).toEqual(['added:menu'])
  })

  test('a component added since the last publication can be published', async () => {
    const { editor, publish, changes } = open(componentsOf({ Button: 80 }))
    await publish('button')
    editor.graph.createNode('COMPONENT', editor.state.currentPageId, { name: 'Tooltip' })
    expect(await changes()).toEqual(['added:tooltip'])
    expect(await publish('tooltip')).toEqual(['button', 'tooltip'])
  })

  test('the copy in a duplicated frame is another asset, and the first keeps its key', async () => {
    const { editor, publish, changes } = open(componentsOf({}))
    const { graph, state } = editor
    const frame = graph.createNode('FRAME', state.currentPageId, { width: 200, height: 200 })
    graph.createNode('COMPONENT', frame.id, { name: 'Button', componentKey: 'button' })
    await publish('button')
    editor.select([frame.id])
    editor.duplicateSelected()
    expect(await changes()).toEqual(['added:button-2'])
    expect(await publish('button-2')).toEqual(['button', 'button-2'])
  })

  test('another library’s component with the same key is not published with it', async () => {
    const { editor, publish } = open(componentsOf({ Button: 80 }))
    const other = await publishKit(new MemoryLibraryCatalog(), componentsOf({ Button: 50 }))
    other.manifest.libraryId = 'other'
    materializeLibraryAsset(editor.graph, other, 'button')
    expect(await publish('button')).toEqual(['button'])
  })
})
