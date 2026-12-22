import { describe, expect, test } from 'bun:test'

import { at, instanceRecord, record } from '#core-tests/helpers/fig/records'
import { add } from '#core-tests/helpers/sketch'

import { FigmaAPI } from '@kalka/core'
import { interpretInstance, materializeInstance } from '@kalka/fig/instance-overrides'
import { SceneGraph } from '@kalka/scene-graph'

// Figma stores what it laid out: for a component, and again for each instance where it differs.

describe('what Figma laid out in an instance', () => {
  test('replaces the letters of the component when its text does', () => {
    const laidOut = (x: number) => ({ derivedTextData: { layoutSize: { x, y: 94 } } })
    const records = [
      record(1, 'SYMBOL'),
      record(2, 'TEXT', { textData: { characters: 'Typography' }, ...laidOut(415) }, 1),
      instanceRecord(3, 1, {
        symbolOverrides: [{ guidPath: at(2), textData: { characters: 'Toolbars' } }],
        derivedSymbolData: [{ guidPath: at(2), ...laidOut(310) }]
      })
    ]
    const lettersWith = (derivedBounds: boolean) =>
      interpretInstance(records, '1:3', { derivedBounds }).children[0].properties.derivedTextData

    // Without it there are none: those of the component spell something else.
    expect(lettersWith(false)).toBeUndefined()
    expect(lettersWith(true)?.layoutSize).toEqual({ x: 310, y: 94 })
    expect(records[1].derivedTextData?.layoutSize).toEqual({ x: 415, y: 94 })
  })

  test('is the size of its text until the text is edited', () => {
    const size = { x: 67, y: 24 }
    const textData = { characters: 'Source' }
    const records = [
      record(1, 'SYMBOL'),
      record(2, 'TEXT', { size, textData, derivedTextData: { layoutSize: size } }, 1),
      instanceRecord(3, 1, { derivedSymbolData: [{ guidPath: at(2), size: { x: 213, y: 24 } }] })
    ]
    const graph = new SceneGraph()
    const component = add(graph, 'COMPONENT', 'Button')
    const { root } = materializeInstance(
      graph,
      graph.getPages()[0].id,
      interpretInstance(records, '1:3', { derivedBounds: true }),
      new Map([['1:1', component.id]])
    )

    const [label] = graph.getChildren(root.id)
    expect(label.derivedLayout).toEqual({ width: 213, height: 24 })
    new FigmaAPI(graph).wrapNode(label.id).characters = 'Edited'
    expect(label.derivedLayout).toBeNull()
  })

  test('is the outline and size of a shape, and leaves the records alone', () => {
    const outline = (commandsBlob: number) => [{ commandsBlob, windingRule: 'NONZERO' as const }]
    const own = { size: { x: 375, y: 39 }, fillGeometry: outline(1) }
    const shared = { size: { x: 2650, y: 44 }, fillGeometry: outline(0) }
    const records = [
      record(1, 'SYMBOL'),
      record(2, 'VECTOR', shared, 1),
      instanceRecord(3, 1, { derivedSymbolData: [{ guidPath: at(2), ...own }] })
    ]
    const asRead = structuredClone(records)
    const shapeWith = (derivedBounds: boolean) =>
      interpretInstance(records, '1:3', { derivedBounds }).children[0].properties

    expect(shapeWith(true)).toMatchObject(own)
    expect(shapeWith(false).size).toEqual(shared.size)
    expect(records).toEqual(asRead)
  })
})
