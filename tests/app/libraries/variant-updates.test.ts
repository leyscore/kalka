import { expect, test } from 'bun:test'

import { materializeLibraryAsset, MemoryLibraryCatalog } from '@kalka/core/library'
import { SceneGraph } from '@kalka/scene-graph'

import { createEditorStore } from '@/app/editor/session'
import { LibraryService } from '@/app/libraries/service'

function buttonSet(width: number, variantKeys: boolean) {
  const graph = new SceneGraph()
  const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, {
    name: 'Button',
    componentKey: 'button'
  })
  for (const [index, size] of ['Small', 'Large'].entries())
    graph.createNode('COMPONENT', set.id, {
      name: `Size=${size}`,
      componentKey: variantKeys ? `button-${size.toLowerCase()}` : null,
      componentPropertyValues: { Size: size },
      y: index * 100,
      width: width * (index + 1)
    })
  return graph
}

for (const variantKeys of [false, true]) {
  test(`an instance of a variant ${variantKeys ? 'with' : 'without'} a key is offered its update and takes it`, async () => {
    const catalog = new MemoryLibraryCatalog()
    const input = { libraryId: 'kit', name: 'Kit' }
    const first = await catalog.publishRevision({ ...input, graph: buttonSet(80, variantKeys) })
    const consumer = new SceneGraph()
    const { componentSetId } = materializeLibraryAsset(consumer, first, 'button')
    const large = consumer.getChildren(componentSetId ?? '')[1]
    const instance = consumer.createInstance(large.id, consumer.getPages()[0].id)
    if (!instance) throw new Error('Expected an instance')
    await catalog.publishRevision({
      ...input,
      graph: buttonSet(120, variantKeys),
      previousRevisionId: first.manifest.revisionId
    })
    const editor = createEditorStore(consumer)
    const service = new LibraryService(catalog)
    await service.listLibraries()

    expect(await service.getUpdateGroups(editor)).toMatchObject([
      { libraryId: 'kit', assetKey: 'button', instanceIds: [instance.id] }
    ])
    await service.applyInstanceUpdate(editor, instance.id)
    expect(editor.graph.getNode(instance.id)?.width).toBe(240)
    expect(await service.getUpdateGroups(editor)).toEqual([])
    editor.undoAction()
    expect(editor.graph.getNode(instance.id)?.componentId).toBe(large.id)
  })
}
