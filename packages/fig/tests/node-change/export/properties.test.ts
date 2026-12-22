import { describe, expect, test } from 'bun:test'

import { componentPropDefsOf, componentPropRefsOf } from '#fig-tests/helpers/component-props'
import {
  buildComponentPropIndex,
  mapToFigmaType,
  ExportSession,
  writeLayer,
  type SceneNodeToKiwiOptions
} from '#fig/node-change/index'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

type Definition = SceneNode['componentPropertyDefinitions'][number]

/** A document, and what writes its layers in one file, a call after the other. */
function draw(options: SceneNodeToKiwiOptions = {}) {
  const graph = new SceneGraph()
  const [{ id: pageId }] = graph.getPages()
  const nextId = { value: 2 }
  const component = (fields: Partial<SceneNode>) => graph.createNode('COMPONENT', pageId, fields)
  const write = (node: SceneNode): NodeChange[] =>
    writeLayer(new ExportSession(graph, [], nextId, options), node, { sessionID: 1, localID: 1 }, 0)
  return { graph, pageId, component, write }
}

const define = (...definitions: Definition[]) => ({ componentPropertyDefinitions: definitions })
const swapFrom = (defaultValue: string, preferredValues?: string[]): Definition => ({
  id: 'prop:swap',
  name: 'Icon',
  type: 'INSTANCE_SWAP',
  defaultValue,
  ...(preferredValues && { preferredValues })
})

test('Figma calls a component a symbol', () => {
  expect(mapToFigmaType('COMPONENT')).toBe('SYMBOL')
})

// Figma names a property by a GUID. One made in Kalka has an id of another form.
describe('a property made in Kalka', () => {
  test('is given a GUID', () => {
    const { graph, pageId, write } = draw()
    const variantOptions = ['Primary', 'Secondary']
    const set = graph.createNode('COMPONENT_SET', pageId, {
      ...define({
        id: 'prop:style',
        name: 'Style',
        type: 'VARIANT',
        defaultValue: 'Primary',
        variantOptions
      })
    })
    const definitions = componentPropDefsOf(write(set)[0]) ?? []
    expect(definitions.map(({ name }) => name)).toEqual(['Style'])
    expect(definitions[0].id).toEqual({
      sessionID: expect.any(Number) as number,
      localID: expect.any(Number) as number
    })
  })

  test('has the same one on the layers tied to it, written with the component', () => {
    const { graph, component, write } = draw()
    const label: Definition = { id: 'prop:label', name: 'Label', type: 'TEXT', defaultValue: 'Go' }
    const button = component(define(label))
    graph.createNode('TEXT', button.id, {
      componentPropertyReferences: [{ propertyId: label.id, field: 'TEXT' }]
    })
    const [defined, tied] = write(button)
    expect(componentPropRefsOf(tied)?.map(({ defID }) => defID)).toEqual([
      componentPropDefsOf(defined)?.[0].id
    ])
  })

  test('has the same one on the layers written after, for who keeps the GUIDs given', () => {
    const { graph, component, write } = draw({
      nodeIdToGuid: new Map(),
      propertyIdToGuid: new Map()
    })
    const button = component(define(swapFrom('')))
    const [{ componentPropDefs }] = write(button)
    const icon = graph.createNode('INSTANCE', button.id, {
      componentPropertyReferences: [{ propertyId: 'prop:swap', field: 'INSTANCE_SWAP' }]
    })
    const [tied] = write(icon)
    const [definition] = componentPropDefsOf({ componentPropDefs }) ?? []
    expect(definition.id).toBeDefined()
    expect(componentPropRefsOf(tied)?.[0].defID).toEqual(definition.id)
  })
})

describe('a property that swaps a component', () => {
  const writtenSwap = (record: NodeChange) => componentPropDefsOf(record)?.[0]

  test('starts from the record that this component is written as', () => {
    const { component, write } = draw({ nodeIdToGuid: new Map(), propertyIdToGuid: new Map() })
    const tune = component({ componentKey: 'tune' })
    const button = component(define(swapFrom(tune.id)))
    const [[icon], [record]] = [write(tune), write(button)]
    expect(writtenSwap(record)?.initialValue).toEqual({ guidValue: icon.guid })
    expect(writtenSwap(record)?.preferredValues).toBeUndefined()
  })

  test('still names a component of a file that is not there', () => {
    const { component, write } = draw()
    const [record] = write(component(define(swapFrom('70:1'))))
    expect(writtenSwap(record)?.initialValue).toEqual({ guidValue: { sessionID: 70, localID: 1 } })
  })

  test('names those it prefers by their keys', () => {
    const { component, write } = draw()
    const tune = component({ componentKey: 'tune' })
    const [record] = write(component(define(swapFrom(tune.id, [tune.id, 'from-a-library']))))
    expect(writtenSwap(record)?.preferredValues?.instanceSwapValues).toEqual(
      ['tune', 'from-a-library'].map((key) => ({ type: 'COMPONENT', key }))
    )
  })
})

test('an instance is written the same with the properties of the document found beforehand', () => {
  const label: Definition = { id: '1:100', name: 'Label', type: 'TEXT', defaultValue: 'Go' }
  const written = [false, true].map((beforehand) => {
    const options: SceneNodeToKiwiOptions = {}
    const { graph, pageId, component, write } = draw(options)
    const button = component(define(label))
    if (beforehand) {
      const index = buildComponentPropIndex(graph)
      expect(index.get(label.id)).toBe(button.componentPropertyDefinitions[0])
      options.componentPropertyDefinitionsById = index
    }
    const instance = graph.createNode('INSTANCE', pageId, {
      componentId: button.id,
      componentPropertyAssignments: { [label.id]: 'Send' }
    })
    return write(instance)[0].componentPropAssignments
  })
  expect(written[0]).toHaveLength(1)
  expect(written[1]).toEqual(written[0])
})
