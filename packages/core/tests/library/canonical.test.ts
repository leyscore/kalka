import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { canonicalJSONString, canonicalLibraryNode, LayerWriter } from '#core/library/canonical'

/** The rules of the canonical text spelled out the slow way, with sorted copies. */
function sortedCopy(value: unknown): unknown {
  if (value instanceof Uint8Array) return { $bytes: [...value] }
  if (Array.isArray(value)) return value.map(sortedCopy)
  if (!value || typeof value !== 'object') return value
  const entries = Object.entries(value).filter(([, entry]) => entry !== undefined)
  entries.sort(([a], [b]) => (a < b ? -1 : 1))
  return Object.fromEntries(entries.map(([key, entry]) => [key, sortedCopy(entry)]))
}

function pageOf(graph: SceneGraph): string {
  return graph.getPages()[0].id
}

/** A card with two icons, one of them inside a button. */
function nestedLibrary() {
  const graph = new SceneGraph()
  const icon = graph.createNode('COMPONENT', pageOf(graph), { name: 'Icon', componentKey: 'icon' })
  graph.createNode('ELLIPSE', icon.id, { width: 12 })
  const button = graph.createNode('COMPONENT', pageOf(graph), {
    name: 'Button',
    componentKey: 'button'
  })
  graph.createInstance(icon.id, button.id)
  const card = graph.createNode('COMPONENT', pageOf(graph), { name: 'Card', componentKey: 'card' })
  graph.createInstance(button.id, card.id)
  graph.createInstance(icon.id, card.id)
  return { graph, icon, button, card }
}

const textOf = (graph: SceneGraph, node: SceneNode) => new LayerWriter(graph).asset(node)

describe('canonical text', () => {
  test('orders keys, leaves out undefined and writes bytes', () => {
    const value = {
      b: [undefined, null, Number.NaN, -0, 1e21],
      a: 'é "quoted"\n',
      10: true,
      9: new Uint8Array([0, 255]),
      '-1': {},
      gone: undefined
    }
    expect(canonicalJSONString(value)).toBe(
      '{"9":{"$bytes":[0,255]},"10":true,"-1":{},"a":"é \\"quoted\\"\\n","b":[null,null,null,0,1e+21]}'
    )
    expect(canonicalJSONString(value)).toBe(JSON.stringify(sortedCopy(value)))
  })

  test('writes a layer as its sorted copy would be', () => {
    const { graph, card } = nestedLibrary()
    const content = canonicalLibraryNode(graph, card)
    expect(textOf(graph, card)).toBe(JSON.stringify(sortedCopy(content)))
  })

  test('does not depend on ids, names or places in the document', () => {
    const first = nestedLibrary()
    const second = nestedLibrary()
    second.graph.updateNode(second.icon.id, { name: 'Renamed' })
    expect(textOf(second.graph, second.card)).toBe(textOf(first.graph, first.card))
  })

  test('changes with a component used two levels down', () => {
    const { graph, icon, card } = nestedLibrary()
    const before = textOf(graph, card)
    graph.updateNode(graph.getChildren(icon.id)[0].id, { width: 13 })
    expect(textOf(graph, card)).not.toBe(before)
  })

  test('is the same whether or not the writer wrote the components before', () => {
    const { graph, icon, button, card } = nestedLibrary()
    // A component used inside itself is left out there, and only there.
    graph.createNode('INSTANCE', icon.id, { componentId: card.id })
    const shared = new LayerWriter(graph)
    for (const root of [card, icon, button, card, button, icon]) {
      expect(shared.asset(root)).toBe(textOf(graph, root))
    }
  })

  test('takes what a .fig file rewrites for the same layer', () => {
    const graph = new SceneGraph()
    const plain = {
      type: 'SOLID',
      color: { r: 1, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true
    } as const
    const label = graph.createNode('TEXT', pageOf(graph), { lineHeight: null, fills: [plain] })
    const reread = graph.createNode('TEXT', pageOf(graph), {
      lineHeight: 17,
      fills: [{ ...plain, blendMode: 'NORMAL' }],
      fontFeatures: [
        { tag: 'LIGA', enabled: true },
        { tag: 'CALT', enabled: true }
      ]
    })
    expect(textOf(graph, reread)).toBe(textOf(graph, label))
  })
})
