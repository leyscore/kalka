import { describe, expect, test } from 'bun:test'

import {
  type Fill,
  SceneGraph,
  type SceneNode,
  setInstanceOverride,
  type Stroke
} from '@kalka/scene-graph'

import { expectDefined } from '../helpers/assert'

const COLOR = 'fills/0/color'

const grey = (shade: number): Fill => ({
  type: 'SOLID',
  color: { r: shade, g: shade, b: shade, a: 1 },
  visible: true,
  opacity: 1
})
const border: Stroke = { ...grey(0), weight: 1, align: 'INSIDE' }

/** A document with two colour variables, and what happens to its layers. */
function palette() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const { id } = graph.createCollection('Colors')
  const [primary, secondary] = ['Primary', 'Secondary'].map(
    (name) => graph.createVariable(name, 'COLOR', id, grey(0.5).color).id
  )
  const layer = (changes: Partial<SceneNode> = {}, parent = page) =>
    graph.createNode('RECTANGLE', parent, changes)
  /** The fields that change on each layer while something runs. */
  const updates = (run: () => void) => {
    const seen: [id: string, fields: string[]][] = []
    const stop = graph.onNodeEvents({
      updated: (updated, changes) => seen.push([updated, Object.keys(changes)])
    })
    run()
    stop()
    return seen
  }
  return { graph, page, primary, secondary, layer, updates }
}

describe('binding a variable', () => {
  test('is kept in a new object, and undone once', () => {
    const { graph, primary, layer, updates } = palette()
    const node = layer({ fills: [grey(0.5)] })
    const before = node.boundVariables
    graph.bindVariable(node.id, COLOR, primary)
    expect(node.boundVariables).not.toBe(before)
    expect(node.boundVariables[COLOR]).toBe(primary)

    const unbind = () => graph.unbindVariable(node.id, COLOR)
    expect(updates(unbind)).toEqual([[node.id, expect.arrayContaining(['boundVariables'])]])
    expect(node.boundVariables[COLOR]).toBeUndefined()
    expect(updates(unbind)).toEqual([])
  })

  test.each([
    ['a field that has no variables', 'someRandomField', /Unknown binding field/],
    ['a fill far past the last', 'fills/5/color', /out of range/],
    ['the fill after the last', 'fills/2/color', /out of range/],
    ['a stroke past the last', 'strokes/3/color', /out of range/]
  ])('refuses %s', (_name, field, reason) => {
    const { graph, primary, layer } = palette()
    const { id } = layer({ fills: [grey(0.1), grey(0.2)], strokes: [border] })
    expect(() => graph.bindVariable(id, field, primary)).toThrow(reason)
  })

  test('refuses the first fill of a layer without fills', () => {
    const { graph, primary, layer } = palette()
    const { id } = layer({ fills: [] })
    expect(() => graph.bindVariable(id, COLOR, primary)).toThrow(/out of range/)
  })
})

describe('bindings of fills that change', () => {
  test('go with the fill, and are part of the same update', () => {
    const { graph, primary, secondary, layer, updates } = palette()
    const node = layer({ fills: [grey(0.1), grey(0.2)] })
    graph.bindVariable(node.id, COLOR, primary)
    graph.bindVariable(node.id, 'fills/1/color', secondary)
    const seen = updates(() => graph.updateNode(node.id, { fills: [] }))
    expect(seen[0]).toEqual([node.id, expect.arrayContaining(['fills', 'boundVariables'])])
    expect(node.boundVariables).toEqual({})
  })

  test.each([
    ['another field of a fill that goes', 'fills/1/somethingElse', []],
    ['no index', 'fills/blendMode', [grey(0.2)]],
    ['a negative index', 'fills/-1/color', [grey(0.2)]]
  ])('go when an old file has %s in them', (_name, field, fills) => {
    const { graph, primary, layer } = palette()
    const node = layer({ fills: [grey(0.1), grey(0.2)] })
    graph.setNodeFieldsRaw(node.id, { boundVariables: { [field]: primary } })
    expect(node.boundVariables[field]).toBe(primary)
    graph.updateNode(node.id, { fills })
    expect(node.boundVariables[field]).toBeUndefined()
  })
})

describe('bindings in a component', () => {
  /** A component whose layer is bound, its instance, and a change of the binding. */
  function button() {
    const { graph, page, primary, secondary, layer } = palette()
    const component = graph.createNode('COMPONENT', page)
    const background = layer({ fills: [grey(0.5)] }, component.id)
    graph.bindVariable(background.id, COLOR, primary)
    const instance = expectDefined(graph.createInstance(component.id, page), 'instance')
    const [copy] = graph.getChildren(instance.id)
    const rebind = () => {
      graph.bindVariable(background.id, COLOR, secondary)
      graph.syncInstances(component.id)
    }
    return { instance, background, copy, rebind, primary, secondary }
  }

  test('reach its instances, each with its own copy', () => {
    const { background, copy, rebind, primary, secondary } = button()
    expect(copy.boundVariables[COLOR]).toBe(primary)
    rebind()
    expect(copy.boundVariables[COLOR]).toBe(secondary)
    expect(copy.boundVariables).not.toBe(background.boundVariables)
  })

  test('leave the instance that has its own', () => {
    const { instance, copy, rebind, primary } = button()
    setInstanceOverride(instance.instanceOverrides, instance.id, copy.id, 'boundVariables')
    rebind()
    expect(copy.boundVariables[COLOR]).toBe(primary)
  })
})
