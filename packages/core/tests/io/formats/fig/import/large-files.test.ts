import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { parseFixture, VALID_NODE_TYPES } from '#core-tests/helpers/fig/fixtures'
import { collectAllNodes } from '#core-tests/helpers/fig/traversal'
import { heavy } from '#core-tests/helpers/test-utils'

import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { populateFigPage } from '@kalka/core/io/formats/fig'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { releaseFigPopulationWorker } from '#core/kiwi/fig/population/client'

setDefaultTimeout(180_000)

for (const [file, page, pageId] of [
  ['material3.fig', 'Checkboxes', '55141:14173'],
  ['nuxtui.fig', 'Button', '69:12607']
]) {
  heavy(`the page ${page} of ${file}, loaded alone`, () => {
    let graph: SceneGraph
    let pageIds: string[]
    let loaded: string
    let layers: SceneNode[]

    beforeAll(async () => {
      graph = await parseFixture(file, { populate: 'none' })
      expect(collectAllNodes(graph)).toEqual([])
      const pages = graph.getPages()
      pageIds = pages.map(({ id }) => id)
      loaded = expectDefined(pages.find(({ source }) => source.id === pageId)).id
      expect(populateFigPage(graph, loaded)).toBeTrue()
      layers = collectAllNodes(graph)
    })
    afterAll(() => releaseFigPopulationWorker(graph))

    test('leaves the other pages empty and is not loaded twice', () => {
      expect(pageIds.length).toBeGreaterThan(1)
      expect(graph.getChildren(loaded)).not.toBeEmpty()
      // The first page of both files is an introduction that no component needs.
      expect(graph.getChildren(pageIds[0])).toEqual([])

      expect(populateFigPage(graph, loaded)).toBeFalse()
      expect(graph.getPages().map(({ id }) => id)).toEqual(pageIds)
      expect(collectAllNodes(graph).map(({ id }) => id)).toEqual(layers.map(({ id }) => id))
    })

    test('brings the component of every copy with it', () => {
      const copies = layers.filter(({ type }) => type === 'INSTANCE')
      expect(copies).not.toBeEmpty()
      const orphans = copies.filter(
        ({ componentId }) => graph.getNode(componentId ?? '')?.type !== 'COMPONENT'
      )
      expect(orphans.map(({ name }) => name)).toEqual([])
    })

    test('has layers and colors Kalka can draw', () => {
      expect(layers.filter(({ type }) => !VALID_NODE_TYPES.has(type))).toEqual([])
      const colors = layers.flatMap(({ fills }) =>
        fills.filter(({ type }) => type === 'SOLID').map(({ color }) => color)
      )
      expect(colors).not.toBeEmpty()
      const outside = colors.filter((color) =>
        Object.values(color).some((part) => !(part >= 0 && part <= 1))
      )
      expect(outside).toEqual([])
    })
  })
}

heavy('the components of real files', () => {
  test('keep the identity their library gave them', async () => {
    const layers = [...(await parseFixture('gold-preview.fig')).getAllNodes()]
    const key = '26164e029c485511adfa634522024c7c23e7bb81'

    expect(layers.find(({ componentKey }) => componentKey === key)).toMatchObject({
      sourceLibraryKey: expect.stringMatching(/^lk-/),
      publishId: '4132:5801',
      overrideKey: '4132:5801',
      sharedSymbolVersion: '4152:1913',
      isSymbolPublishable: false
    })
  })

  test('keep their documentation and variants, and every text survives a save', async () => {
    const graph = await parseFixture('material3.fig')
    const layers = [...graph.getAllNodes()]
    const set = expectDefined(
      layers.find(({ type, name }) => type === 'COMPONENT_SET' && name === 'Button')
    )
    expect(set.isPublishable).toBeTrue()
    expect(set.symbolDescription).toContain('Buttons communicate actions')
    const guide = 'https://m3.material.io/components/buttons/overview'
    expect(set.symbolLinks.map(({ uri }) => uri)).toContain(guide)
    expect(set.componentPropertyDefinitions.map(({ name }) => name)).toContain('State')
    const disabled = graph.getChildren(set.id).find(({ name }) => name.includes('State=Disabled'))
    expect(disabled?.variantPropSpecs).not.toBeEmpty()
    const values = disabled?.componentPropertyValues ?? {}
    expect(values.State).toBe('Disabled')
    expect(Object.keys(values).toSorted()).toEqual(['Size', 'State', 'Type'])

    const texts = (of: Iterable<SceneNode>) => [...of].filter(({ type }) => type === 'TEXT')
    const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)

    const saved = texts(reopened.getAllNodes())
    expect(saved).toHaveLength(texts(layers).length)
    expect(saved.slice(0, 10).filter(({ text }) => !text)).toEqual([])
  })
})
