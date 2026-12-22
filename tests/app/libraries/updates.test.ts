import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import {
  materializeLibraryAsset,
  MemoryLibraryCatalog,
  type ComponentLibraryRevision
} from '@kalka/core/library'
import { SceneGraph } from '@kalka/scene-graph'

import { createEditorStore } from '@/app/editor/session'
import { LibraryService } from '@/app/libraries/service'
import { updateGroupsOnPage } from '@/app/libraries/updates'

import { componentsOf, publishKit } from '#tests/helpers/library-kit'

beforeEach(() => {
  spyOn(console, 'warn').mockImplementation(() => undefined)
})
// A spy left on the console would count what later files warn about.
afterEach(() => mock.restore())

/** An editor using the first of two revisions of `kit`, made by `draw` with each width. */
async function useOldKit(draw: (width: number) => SceneGraph) {
  const catalog = new MemoryLibraryCatalog()
  const first = await publishKit(catalog, draw(80))
  const latest = await publishKit(catalog, draw(120), first.manifest.revisionId)
  const editor = createEditorStore(new SceneGraph())
  const service = new LibraryService(catalog)
  await service.enable(editor, 'kit', first.manifest.revisionId)
  const insert = (assetKey: string, variantValues?: Record<string, string>) =>
    service.insertComponent({ libraryId: 'kit', assetKey, variantValues })
  const groups = async () =>
    (await service.getUpdateGroups(editor)).map(({ assetKey, instanceIds }) => [
      assetKey,
      instanceIds
    ])
  return { catalog, first, latest, editor, service, insert, groups }
}

const widthOf = ({ graph }: { graph: SceneGraph }, id: string) => graph.getNode(id)?.width

describe('offering updates', () => {
  test('lists the instances that changed by asset, and brings nothing into the document', async () => {
    const { editor, service, latest, insert, groups } = await useOldKit((width) =>
      componentsOf({ Button: width, Card: 200, Menu: width })
    )
    const [button, , menu, again] = [
      await insert('button'),
      await insert('card'),
      await insert('menu'),
      await insert('button')
    ]
    const before = [...editor.graph.nodeIds()]
    expect(await groups()).toEqual([
      ['button', [button.id, again.id]],
      ['menu', [menu.id]]
    ])
    expect(service.updates.value).toMatchObject([
      { libraryId: 'kit', latestRevisionId: latest.manifest.revisionId }
    ])
    expect([...editor.graph.nodeIds()]).toEqual(before)
  })

  test('can be kept to one page', async () => {
    const { editor, service, insert } = await useOldKit((width) => componentsOf({ Button: width }))
    const here = await insert('button')
    const elsewhere = editor.graph.addPage('Next')
    const there = editor.graph.createInstance(here.componentId, elsewhere.id)
    const all = await service.getUpdateGroups(editor)
    const on = (pageId: string) =>
      updateGroupsOnPage(editor.graph, all, pageId).map((group) => group.instanceIds)
    expect(on(editor.state.currentPageId)).toEqual([[here.id]])
    expect(on(elsewhere.id)).toEqual([[there?.id ?? '']])
    expect(on('none')).toEqual([])
  })

  test('leaves out instances inside the document’s own copies of library components', async () => {
    const { editor, service, insert, groups } = await useOldKit((width) => {
      const graph = componentsOf({ Icon: width, Card: width * 2 })
      const [icon, card] = graph.nodesOfType('COMPONENT')
      graph.createInstance(icon.id, card.id)
      return graph
    })
    const card = await insert('card')
    await service.applyInstanceUpdate(editor, card.id)
    expect(widthOf(editor, card.id)).toBe(240)
    // The old copy of the card, on a hidden page, still shows the old icon.
    expect(await groups()).toEqual([])
  })

  test('a library that is not on this device does not hide the updates of the others', async () => {
    const { editor, service, insert, groups } = await useOldKit((width) =>
      componentsOf({ Button: width })
    )
    const button = await insert('button')
    const missing = { libraryId: 'missing', revisionId: 'gone', enabled: true }
    editor.graph.enabledLibraries = new Map([
      ['missing', missing],
      ...editor.graph.enabledLibraries
    ])
    await service.refresh(editor)
    expect(service.enabledAssets.value.map((item) => item.asset.key)).toEqual(['button'])
    expect(service.updates.value.map((item) => item.libraryId)).toEqual(['kit'])
    expect(await groups()).toEqual([['button', [button.id]]])
  })

  test('an instance of a version that can no longer be read is offered the latest', async () => {
    const catalog = new MemoryLibraryCatalog()
    const old = await publishKit(new MemoryLibraryCatalog(), componentsOf({ Button: 80 }))
    await publishKit(catalog, componentsOf({ Button: 120 }))
    const graph = new SceneGraph()
    const { componentId } = materializeLibraryAsset(graph, old, 'button')
    const instance = graph.createInstance(componentId, graph.getPages()[0].id)
    const service = new LibraryService(catalog)
    await service.listLibraries()
    expect(await service.getUpdateGroups(createEditorStore(graph))).toMatchObject([
      { assetKey: 'button', instanceIds: [instance?.id] }
    ])
  })

  test('a slow refresh for one document does not replace what another one opened since shows', async () => {
    const catalog = new MemoryLibraryCatalog()
    await publishKit(catalog, componentsOf({ Button: 80 }))
    const service = new LibraryService(catalog)
    const [slow, open] = [new SceneGraph(), new SceneGraph()].map((graph) =>
      createEditorStore(graph)
    )
    await service.enable(slow, 'kit')

    const read = catalog.listLibraries.bind(catalog)
    const answer = Promise.withResolvers<boolean>()
    const list = spyOn(catalog, 'listLibraries').mockImplementationOnce(async () => {
      await answer.promise
      return read()
    })
    const overtaken = service.refresh(slow)
    await service.refresh(open)
    answer.resolve(true)
    await overtaken
    expect(list).toHaveBeenCalledTimes(2)
    expect(service.enabledAssets.value).toEqual([])
  })
})

/** A Button in two sizes, whose variants have keys of their own or not. */
function buttonSizes(width: number, variantKeys: boolean) {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const set = graph.createNode('COMPONENT_SET', page.id, { name: 'Button', componentKey: 'button' })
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

describe('updating instances', () => {
  for (const variantKeys of [false, true])
    test(`an instance of a variant ${variantKeys ? 'with' : 'without'} a key takes its update, and Undo takes it back`, async () => {
      const { editor, service, insert, groups } = await useOldKit((width) =>
        buttonSizes(width, variantKeys)
      )
      const { id, componentId } = await insert('button', { Size: 'Large' })
      expect(widthOf(editor, id)).toBe(160)
      expect(await groups()).toEqual([['button', [id]]])
      await service.applyInstanceUpdate(editor, id)
      expect(widthOf(editor, id)).toBe(240)
      expect(await groups()).toEqual([])
      editor.undoAction()
      expect(editor.graph.getNode(id)?.componentId).toBe(componentId)
      editor.redoAction()
      expect(widthOf(editor, id)).toBe(240)
    })

  test('several assets update as one step, and only the instances asked for', async () => {
    const { editor, service, insert, groups } = await useOldKit((width) =>
      componentsOf({ Button: width, Menu: width })
    )
    const [button, kept, menu] = [
      await insert('button'),
      await insert('button'),
      await insert('menu')
    ]
    const widths = () => [button, kept, menu].map(({ id }) => widthOf(editor, id))
    await service.applyUpdateGroups(editor, [
      { libraryId: 'kit', assetKey: 'button', instanceIds: [button.id] },
      { libraryId: 'kit', assetKey: 'menu', instanceIds: [menu.id] }
    ])
    expect(widths()).toEqual([120, 80, 120])
    expect(await groups()).toEqual([['button', [kept.id]]])
    editor.undoAction()
    expect(widths()).toEqual([80, 80, 80])
    await service.applyUpdateGroups(editor, [
      { libraryId: 'kit', assetKey: 'button', instanceIds: [kept.id] }
    ])
    expect(widths()).toEqual([80, 120, 80])
  })
})

describe('listing components for agents', () => {
  test('finds them by name in the libraries asked for, preferred ones first', async () => {
    const catalog = new MemoryLibraryCatalog()
    const revisions: ComponentLibraryRevision[] = []
    for (const libraryId of ['web', 'phone']) {
      const details = { libraryId, name: libraryId }
      revisions.push(
        await publishKit(catalog, componentsOf({ Button: 80, Card: 200 }), undefined, details)
      )
    }
    const service = new LibraryService(catalog)
    const editor = createEditorStore(new SceneGraph())
    service.bindEditor(editor)
    editor.graph.enabledLibraries.set('web', {
      libraryId: 'web',
      revisionId: revisions[0].manifest.revisionId,
      enabled: true
    })
    const list = async (filter: Parameters<LibraryService['listComponents']>[0]) =>
      (await service.listComponents(filter)).map(
        ({ libraryId, asset, enabled }) => `${libraryId}/${asset.key}${enabled ? ' on' : ''}`
      )
    service.setPriority('phone', 5)
    service.setPriority('web', 1)
    expect((await list({ name: ' BUTT ' })).slice(0, 2)).toEqual(['phone/button', 'web/button on'])
    expect(await list({ enabledOnly: true })).toEqual(['web/button on', 'web/card on'])
    expect(await list({ libraryId: 'phone', name: 'card' })).toEqual(['phone/card'])
  })
})
