import { beforeEach, describe, expect, test } from 'bun:test'

import { sharedGoldPreviewFixture } from '#core-tests/helpers/fig/fixtures'

import { parseFigBuffer } from '@kalka/fig'
import type { SymbolData } from '@kalka/fig/instance-overrides'
import { guidToString } from '@kalka/kiwi/fig/guid'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { exportFigFile, parseFigFile } from '#core/io'
import { extractExportGraph, extractPageContext } from '#core/io/subgraph'

/**
 * A page with a card, whose toggle is switched off, and a note beside it. The toggle's set is on
 * a page of its own.
 */
class Kit {
  readonly graph = new SceneGraph()
  readonly page = this.graph.getPages()[0]
  readonly library = this.graph.addPage('Library')
  readonly set = this.graph.createNode('COMPONENT_SET', this.library.id, { name: 'Toggle' })
  readonly off = this.graph.createNode('COMPONENT', this.set.id, { name: 'On=No' })
  readonly on = this.graph.createNode('COMPONENT', this.set.id, { name: 'On=Yes' })
  readonly knob = this.graph.createNode('ELLIPSE', this.off.id, { name: 'Knob' })
  readonly card = this.graph.createNode('FRAME', this.page.id, { name: 'Card' })
  readonly note = this.graph.createNode('TEXT', this.page.id, { name: 'Note', text: 'Later' })
  readonly toggle = this.instance()

  private instance(): SceneNode {
    const made = this.graph.createInstance(this.off.id, this.card.id)
    if (!made) throw new Error('The toggle has no instance')
    return made
  }

  /** Which of the kit's layers a copy holds, by the names they have here. */
  heldBy(copy: SceneGraph): string[] {
    const layers = ['set', 'off', 'on', 'knob', 'card', 'note', 'toggle', 'library'] as const
    return layers.filter((layer) => copy.hasNode(this[layer].id))
  }
}

let kit: Kit
beforeEach(() => {
  kit = new Kit()
})

describe('part of a page', () => {
  const context = (options?: Parameters<typeof extractPageContext>[1]) =>
    extractPageContext({ graph: kit.graph, pageId: kit.page.id, nodeIds: [kit.card.id] }, options)

  test('comes with the components it uses, and their variants when asked', () => {
    const needed = ['set', 'off', 'knob', 'card', 'toggle', 'library']
    expect(kit.heldBy(context())).toEqual(needed)
    expect(kit.heldBy(context({ componentSets: true }))).toEqual(needed.toSpliced(2, 0, 'on'))
  })

  test('comes with the component alone when an instance is of another instance', () => {
    const between = kit.graph.createInstance(kit.off.id, kit.library.id)?.id ?? ''
    kit.graph.updateNode(kit.toggle.id, { componentId: between })
    const copy = context()
    expect([kit.off.id, between].map((id) => copy.hasNode(id))).toEqual([true, false])
  })

  test('knows its instances by their component, to keep them alike', () => {
    expect(context().instanceIndex.get(kit.off.id)).toEqual(new Set([kit.toggle.id]))
  })

  test('has variables and images of its own, unless it is only to be looked at', () => {
    const { graph } = kit
    const own = context()
    expect(own.variables === graph.variables || own.images === graph.images).toBe(false)
    const { variables, images, variableCollections } = context({ shareTables: true })
    expect(variables).toBe(graph.variables)
    expect(images).toBe(graph.images)
    expect(variableCollections).toBe(graph.variableCollections)
  })
})

describe('a page to export', () => {
  const page = () => extractExportGraph(kit.graph, { scope: 'page', pageId: kit.page.id })

  test('keeps its layers as they stand, under the root it had', () => {
    const { graph, pageId, nodeIds } = page()
    expect(pageId).toBe(kit.page.id)
    expect(nodeIds).toEqual([kit.card.id, kit.note.id])
    expect(graph.rootId).toBe(kit.graph.rootId)
    expect(graph.getNode(kit.page.id)?.childIds).toEqual([kit.card.id, kit.note.id])
    expect(graph.getNode(kit.card.id)).toEqual(kit.card)
    expect(graph.getNode(kit.note.id)?.text).toBe('Later')
  })

  test('leaves the pages it does not need', () => {
    const plain = kit.graph.addPage('Plain')
    const { graph } = extractExportGraph(kit.graph, { scope: 'page', pageId: plain.id })
    expect(graph.getPages(true).map(({ id }) => id)).toEqual([plain.id])
    expect(kit.heldBy(graph)).toEqual([])
  })

  test('brings the components its instances are of, with their page', () => {
    const { graph } = page()
    expect(graph.getNode(kit.toggle.id)?.type).toBe('INSTANCE')
    expect(graph.getNode(kit.off.id)?.type).toBe('COMPONENT')
    expect(graph.getNode(kit.library.id)?.type).toBe('CANVAS')
  })

  test('saved as .fig, still has instances of components, whose layers are not saved twice', async () => {
    const { buffer } = await exportFigFile(page().graph)
    const { nodeChanges } = parseFigBuffer(buffer as ArrayBuffer)
    const saved = nodeChanges.filter(({ name }) => name === kit.knob.name)
    expect(saved).toHaveLength(1)
    const read = await parseFigFile(buffer as ArrayBuffer)
    const [toggle, ...others] = read.nodesOfType('INSTANCE')
    expect(others).toEqual([])
    expect(toggle.name).toBe(kit.toggle.name)
    expect(read.getNode(toggle.componentId ?? '')).toMatchObject({
      type: 'COMPONENT',
      name: kit.off.name
    })
  })
})

test('a file saved again has its instances by the ids and with the overrides they had', async () => {
  const { graph } = await sharedGoldPreviewFixture()
  const { buffer } = await exportFigFile(graph)
  const { nodeChanges } = parseFigBuffer(buffer as ArrayBuffer)
  const saved = (id: string): SymbolData | undefined => {
    const instance = nodeChanges.find(({ guid }) => guid && guidToString(guid) === id)
    expect(instance?.type).toBe('INSTANCE')
    return instance?.symbolData
  }
  expect(saved('1:3503')?.symbolOverrides).toHaveLength(9)
  expect(saved('1:3503')?.uniformScaleFactor).toBeCloseTo(0.8908, 4)
  expect(saved('1:3491')?.symbolOverrides).toHaveLength(5)
}, 15_000)
