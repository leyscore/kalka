import { describe, expect, test } from 'bun:test'

import { instanceOf, layer, matrix, openLayers, recordsOf } from '#fig-tests/helpers/records'
import type { DerivedSymbolOverride } from '#fig/instance-overrides/types'
import { snapshotInstanceGeometry } from '#fig/node-change/instance/geometry'

import { stringToGuid, UNSET_GUID } from '@kalka/kiwi/fig/guid'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

// An instance is written with the size of each layer in it, by the path of the layer.
describe('the sizes of the layers in an instance', () => {
  function drawBadge() {
    const graph = new SceneGraph()
    const [{ id: pageId }] = graph.getPages()
    const component = graph.createNode('COMPONENT', pageId)
    const box = graph.createNode('RECTANGLE', component.id, { width: 10, height: 20 })
    const instance = graph.createInstance(component.id, pageId)
    if (!instance) throw new Error('The component has no instance')
    const measure = (saved: DerivedSymbolOverride[]) =>
      snapshotInstanceGeometry(graph, instance, stringToGuid, saved, sizeOf)
    return { graph, box, instance, measure }
  }
  const sizeOf = ({ width, height }: SceneNode) => ({ size: { x: width, y: height } })

  test('go with what was saved for them, and are no changes made to them', () => {
    const { box, instance, measure } = drawBadge()
    const guidPath = { guids: [stringToGuid(box.id)] }
    const pathless = { fontSize: 24 }
    const saved = [{ guidPath, fontSize: 12 }, { guidPath, size: { x: 1, y: 1 } }, pathless]
    const before = structuredClone(saved)
    expect(measure(saved)).toEqual([pathless, { guidPath, fontSize: 12, ...sizeOf(box) }])
    expect(saved).toEqual(before)
    expect(instance.instanceOverrides.self).toEqual(new Map())
  })

  test('are refused when two layers have one path', () => {
    const { graph, box, instance, measure } = drawBadge()
    graph.createNode('RECTANGLE', instance.id, { componentId: box.id })
    expect(() => measure([])).toThrow('Ambiguous instance geometry address')
  })

  // Figma gives the same empty key to all the layers that have none.
  test('are told apart in a file whose layers have an empty key', () => {
    const halves = ['Title', 'Body'].map((name, index) =>
      layer('ROUNDED_RECTANGLE', {
        name,
        overrideKey: { ...UNSET_GUID },
        size: { x: 100, y: 20 },
        transform: matrix(0, index * 20)
      })
    )
    const card = layer('SYMBOL', {}, halves)
    const placed = instanceOf(card)
    const { graph, at } = openLayers([card, placed])
    const keys = graph.getChildren(at(placed).id).map(({ overrideKey }) => overrideKey)
    expect(keys).toEqual([null, null])

    const [{ derivedSymbolData }] = recordsOf(graph, at(placed).id)
    const paths = (derivedSymbolData as DerivedSymbolOverride[]).map(({ guidPath }) =>
      JSON.stringify(guidPath)
    )
    expect(paths).toHaveLength(2)
    expect(paths[0]).not.toBe(paths[1])
  })
})
