import { describe, expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import {
  assign,
  define,
  shownBy,
  tiedTo,
  written,
  type Property
} from '#fig-tests/helpers/occurrences'
import { documentOf, idOf, instanceOf, layer, override } from '#fig-tests/helpers/records'
import type { Layer } from '#fig-tests/helpers/records'
import {
  bindSourceProperties,
  componentBindings,
  instanceBindings,
  type BoundPropertyClaim
} from '#fig/instance-overrides/bindings/properties'
import { materializeComponentClosure } from '#fig/instance-overrides/component-closure'
import { materializeInstance } from '#fig/instance-overrides/materialize-instance'
import { mapInstanceSourceChildren } from '#fig/instance-overrides/source-children'

import { hasInstanceOverride, SceneGraph } from '@kalka/scene-graph'

// Setting a layer to what its component has already is still setting it: the layer keeps that when
// the component changes.

/** The layers of an instance and of its component, in a document that has only them. */
function build(component: Layer, placed: Layer) {
  const layers = [component, placed]
  const graph = new SceneGraph()
  const [{ id: pageId }] = graph.getPages()
  const shown = shownBy(placed, layers)
  const closure = materializeComponentClosure(graph, pageId, documentOf(layers), shown)
  const ids = new Map([...closure].map(([id, { materialized }]) => [id, materialized.root.id]))
  const { root } = materializeInstance(graph, pageId, shown, ids, {
    sourceChildren: mapInstanceSourceChildren(shown, closure)
  })
  const componentId = ids.get(idOf(component)) ?? ''
  const [[child], [source]] = [root.id, componentId].map((id) => graph.getChildren(id))
  return { graph, componentId, child, source }
}

test('text written again as it was stays when the component changes its own', () => {
  const label = layer('TEXT', written('Save'))
  const component = layer('SYMBOL', {}, [label])
  const placed = instanceOf(component, {}, [override([label], written('Save'))])
  const { graph, componentId, child, source } = build(component, placed)
  graph.updateNode(source.id, { text: 'Send' })
  graph.syncInstances(componentId)
  expect(child.text).toBe('Save')
})

describe('a layer that a property hides from the start', () => {
  const shown: Property = { id: guid(10, 3), type: 'BOOL', initialValue: { boolValue: false } }
  const hidden = assign([shown, { boolValue: false }])

  test.each([
    ['is not the instance’s own doing', {}, false],
    ['is, once the instance sets that property to the same', hidden, true]
  ])('%s', (_whose, fields, own) => {
    const component = layer('SYMBOL', define(shown), [layer('RECTANGLE', tiedTo(shown))])
    const { graph, child } = build(component, instanceOf(component, fields))
    expect(child.visible).toBe(false)
    expect(hasInstanceOverride(graph, child.id, 'visible')).toBe(own)
  })

  test('is told apart by where the value came from', () => {
    const defaults = componentBindings(define(shown))
    const originOf = (bindings: typeof defaults) => {
      const claims: BoundPropertyClaim[] = []
      const bound = bindSourceProperties(tiedTo(shown), bindings, (claim) => claims.push(claim))
      expect(bound.visible).toBe(false)
      return claims
    }
    const claim = { definitionId: shown.id, field: 'visible' } as const
    expect(originOf(defaults)).toEqual([{ ...claim, origin: 'default' }])
    const assigned = instanceBindings(defaults, hidden.componentPropAssignments)
    expect(originOf(assigned)).toEqual([{ ...claim, origin: 'assignment' }])
  })
})
