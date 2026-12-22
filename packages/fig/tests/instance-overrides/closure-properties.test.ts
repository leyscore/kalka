import { describe, expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { shownBy } from '#fig-tests/helpers/occurrences'
import { documentOf, idOf, instanceOf, layer } from '#fig-tests/helpers/records'
import type { Layer } from '#fig-tests/helpers/records'
import { materializeComponentClosure } from '#fig/instance-overrides/component-closure'

import type { GUID } from '@kalka/kiwi/fig/codec'
import { SceneGraph } from '@kalka/scene-graph'

// The components that an instance needs are made with it. A property that swaps an icon needs the
// one it starts from, even if no layer shows it.

/** Makes what is needed by an instance of a component with such a property. */
function close(others: Layer[], start?: GUID) {
  const property = { id: guid(10, 3), name: 'Icon', type: 'INSTANCE_SWAP' }
  const choices = { instanceSwapValues: [{ key: 'heart', version: 'v1' }] }
  const host = layer('SYMBOL')
  const guidValue = start ?? host.record.guid
  host.record.componentPropDefs = [
    { ...property, initialValue: { guidValue }, preferredValues: choices }
  ]
  const placed = instanceOf(host)
  const layers = [host, ...others, placed]
  const records = documentOf(layers)
  const asRead = structuredClone(records)
  const graph = new SceneGraph()
  const [{ id: pageId }] = graph.getPages()
  const closure = materializeComponentClosure(graph, pageId, records, shownBy(placed, layers))
  expect(records).toEqual(asRead)
  const made = (from: Layer) => closure.get(idOf(from))?.materialized.root
  return { host, made, closure }
}

describe('the icon that a property starts from', () => {
  const expectStart = ({ host, made }: ReturnType<typeof close>, start: Layer) => {
    const icon = made(start)
    expect(icon?.type).toBe('COMPONENT')
    expect(made(host)?.childIds).toEqual([])
    expect(made(host)?.componentPropertyDefinitions).toMatchObject([
      { defaultValue: icon?.id, preferredValues: ['heart'] }
    ])
  }

  test('is made, and is what the property names from then on', () => {
    const star = layer('SYMBOL')
    expectStart(close([star], star.record.guid), star)
  })

  test('can be the component with the property', () => {
    const drawn = close([])
    expectStart(drawn, drawn.host)
  })

  test('cannot be missing', () => {
    expect(() => close([], guid(999, 3))).toThrow()
  })
})

test('an icon that a property prefers is made when the file has that very version', () => {
  expect(close([]).closure.externalPreferredKeys).toEqual(new Set(['heart']))

  const [current, next] = ['v1', 'v2'].map((version) => layer('SYMBOL', { key: 'heart', version }))
  const { made, closure } = close([current, next])
  expect(made(current)).toBeDefined()
  expect(made(next)).toBeUndefined()
  expect(closure.externalPreferredKeys).toEqual(new Set())
})
