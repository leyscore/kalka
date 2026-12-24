import { describe, expect, test } from 'bun:test'

import { charactersOf } from '#fig-tests/helpers/occurrences'
import {
  documentOf,
  idOf,
  instanceOf,
  layer,
  override,
  RED,
  solidPaint
} from '#fig-tests/helpers/records'
import { interpretComponent, interpretInstance } from '#fig/instance-overrides/interpret'
import { materializeInstance } from '#fig/instance-overrides/materialize-instance'
import type { InstanceOccurrence } from '#fig/instance-overrides/occurrence/types'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { SceneGraph } from '@kalka/scene-graph'

import accordion from './fixtures/accordion-source-closure.json'

describe('the layers made for an instance', () => {
  /** The accordion of the shadcn/ui kit, and a document with a component for each it shows. */
  function readAccordion() {
    const shown = interpretInstance(accordion as NodeChange[], '7:283', {
      onUnresolvedProperty: ({ reason }) => expect(reason).toBe('missing-target')
    })
    const graph = new SceneGraph()
    const [{ id: pageId }] = graph.getPages()
    const components = new Map<string, string>()
    const addComponents = ({ mainComponentId, children }: InstanceOccurrence) => {
      if (mainComponentId && !components.has(mainComponentId))
        components.set(mainComponentId, graph.createNode('COMPONENT', pageId).id)
      children.forEach(addComponents)
    }
    addComponents(shown)
    const make = (known = components) => materializeInstance(graph, pageId, shown, known)
    return { shown, graph, components, make }
  }

  test('are of its own, tied to the components in the document', () => {
    const { shown, graph, components, make } = readAccordion()
    const { root, nodes } = make()
    const mainOf = (id: string | null) => components.get(id ?? '') ?? 'none'
    expect(root).toMatchObject({ type: 'INSTANCE', componentId: mainOf('7:186') })
    expect(graph.getChildren(root.id).map(({ componentId }) => componentId)).toEqual(
      ['7:251', '7:156', '7:156'].map(mainOf)
    )
    // Two items show this one label.
    const labels = [...nodes].filter(([{ sourceId }]) => sourceId === '4:483')
    expect(labels.map(([, { text }]) => text)).toEqual(['Is it styled?', 'Is it animated?'])
    expect(labels.map(([from]) => charactersOf(from))).toEqual(labels.map(([, { text }]) => text))
    expect(new Set(labels.map(([, { id }]) => id)).size).toBe(2)

    expect(nodes.get(shown)).toBe(root)
    expect(root.source.orderKey).not.toBeNull()
    for (const [{ properties }, { source }] of nodes) {
      expect(source.id).toBeNull()
      expect(source.orderKey).toBe(properties.parentIndex?.position ?? null)
    }
  })

  test('share no paint with each other, nor with what they were made from', () => {
    const { shown, make } = readAccordion()
    shown.properties.fillPaints = [solidPaint({ ...RED })]
    const before = structuredClone(shown)
    const [[one], [other]] = [make(), make()].map(({ root }) => root.fills)
    expect(one).toEqual(other)
    expect(one).not.toBe(other)
    expect(one.color).not.toBe(other.color)
    expect(one.color).not.toBe(shown.properties.fillPaints[0].color)
    expect(shown).toEqual(before)
  })

  type Accordion = ReturnType<typeof readAccordion>
  test.each<[string, string, (drawn: Accordion) => unknown]>([
    [
      'the last cannot be made',
      'Cannot materialize DOCUMENT',
      ({ shown, make }) => {
        shown.children[2].properties.type = 'DOCUMENT'
        make()
      }
    ],
    [
      'one is inside itself',
      'Repeated or cyclic',
      ({ shown, make }) => {
        shown.children.push(shown)
        make()
      }
    ],
    ['a component is not there', 'Missing materialized component', ({ make }) => make(new Map())]
  ])('are none at all when %s', (_what, message, attempt) => {
    const drawn = readAccordion()
    const { nodeCount } = drawn.graph
    expect(() => attempt(drawn)).toThrow(message)
    expect(drawn.graph.nodeCount).toBe(nodeCount)
  })
})

// Figma keeps such an instance, and which component it was of.
test('an instance whose component was deleted is an instance of nothing', () => {
  const deleted = layer('SYMBOL')
  const orphan = instanceOf(deleted, {}, [override([layer('TEXT')], { opacity: 0.5 })])
  const holder = layer('SYMBOL', {}, [orphan])
  const records = documentOf([holder])
  expect(() => interpretComponent(records, idOf(holder))).toThrow(
    `Missing source node ${idOf(deleted)}`
  )

  const told: unknown[] = []
  const shown = interpretComponent(records, idOf(holder), {
    onMissingComponent: (diagnostic) => void told.push(diagnostic)
  })
  expect(told).toEqual([{ ownerId: idOf(orphan), componentId: idOf(deleted) }])
  const [kept] = shown.children
  expect(kept).toMatchObject({ mainComponentId: null, children: [] })
  expect(kept.properties.symbolData?.symbolID).toEqual(deleted.record.guid)

  const graph = new SceneGraph()
  const { root } = materializeInstance(graph, graph.getPages()[0].id, shown, new Map())
  expect(graph.getChildren(root.id)).toMatchObject([
    { type: 'INSTANCE', componentId: null, childIds: [] }
  ])
})
