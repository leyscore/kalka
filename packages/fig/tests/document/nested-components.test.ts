import { describe, expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import {
  documentOf,
  idOf,
  instanceOf,
  layer,
  openLayers,
  override
} from '#fig-tests/helpers/records'
import type { Layer } from '#fig-tests/helpers/records'
import { checkpointComponent } from '#fig/document/component/checkpoint'
import { materializeDocument } from '#fig/document/materialize'
import { createFigDocumentSession } from '#fig/document/session'

import type { SceneGraph } from '@kalka/scene-graph'

/** A card with a component inside it, which shows a third one from beside the card. */
function drawCard() {
  const text = layer('TEXT', { name: 'Text', textData: { characters: 'New' } })
  const badge = layer('SYMBOL', { name: 'Badge' }, [text])
  const shown = instanceOf(badge, { name: 'Shown' })
  const header = layer('SYMBOL', { name: 'Header' }, [shown])
  const card = layer('SYMBOL', { name: 'Card' }, [header])
  return { text, badge, shown, header, card }
}

const allOf = (graph: SceneGraph, type: 'COMPONENT' | 'INSTANCE') =>
  [...graph.getAllNodes()].filter((node) => node.type === type)

describe('a component inside another', () => {
  test('is one layer there, which its instances are tied to', () => {
    const { badge, header, card } = drawCard()
    const placed = instanceOf(header)
    const { graph, at } = openLayers([card, badge, placed])
    expect(at(header).parentId).toBe(at(card).id)
    expect(at(placed).componentId).toBe(at(header).id)
    expect(allOf(graph, 'COMPONENT')).toHaveLength(3)
  })

  test('has the instances in it, followed and found again as any other', () => {
    const { badge, header, card } = drawCard()
    const { graph, components } = materializeDocument(documentOf([card, badge]))
    const [outer, inner, source] = [card, header, badge].map((each) => {
      const component = components.get(idOf(each))
      if (!component) throw new Error(`No component for ${each.record.name}`)
      return component
    })
    const rootOf = ({ materialized }: typeof outer) => materialized.root

    expect(graph.getChildren(rootOf(outer).id)).toEqual([rootOf(inner)])
    const instances = allOf(graph, 'INSTANCE')
    expect(instances.map(({ name }) => name)).toEqual(['Shown'])
    const [instance] = instances
    expect(instance).toMatchObject({
      parentId: rootOf(inner).id,
      componentId: rootOf(source).id
    })
    const [text] = graph.getChildren(instance.id)
    expect(text.text).toBe('New')
    expect(checkpointComponent(outer).nodes.map(({ nodeId }) => nodeId)).toEqual(
      [rootOf(outer), rootOf(inner), instance, text].map(({ id }) => id)
    )

    changeBadge(graph, rootOf(source).id)
    expect(graph.getChildren(instance.id)).toEqual([text])
    expect(text.text).toBe('Changed')
  })

  test('is in the instances of that one, down to a text changed there alone', () => {
    const { text, badge, shown, card } = drawCard()
    const placed = instanceOf(card, {}, [
      override([shown, text], { textData: { characters: 'Sale' } })
    ])
    const { graph, at } = openLayers([card, badge, placed])
    expect(at(placed, 'Header', 'Shown').componentId).toBe(at(badge).id)
    expect(at(placed, 'Header', 'Shown', 'Text').text).toBe('Sale')
    changeBadge(graph, at(badge).id)
    expect(at(placed, 'Header', 'Shown', 'Text').text).toBe('Sale')
  })

  // One page has the components, the other only shows one of them. Either can be opened first.
  test.each([
    ['first', (components: Layer, design: Layer) => [components, design]],
    ['last', (components: Layer, design: Layer) => [design, components]]
  ])('is made once when the page it is on is loaded %s, after a restart', async (_when, order) => {
    const { badge, header, card } = drawCard()
    const placed = instanceOf(header)
    const parts = layer('CANVAS', { name: 'Parts' }, [card, badge])
    const design = layer('CANVAS', { name: 'Design' }, [placed])
    const file = await figArchiveOf(documentOf([parts, design]))
    const [first, second] = order(parts, design).map(idOf)

    const begun = createFigDocumentSession(file)
    const { graph } = begun
    begun.loadPage(first)
    const layers = new Map([...graph.getAllNodes()].map((node) => [node.id, node]))
    const checkpoint = begun.checkpoint()
    const resumed = createFigDocumentSession(file, {}, { graph, checkpoint })
    expect(resumed.checkpoint()).toEqual(checkpoint)
    resumed.loadPage(second)

    for (const [id, node] of layers) expect(resumed.graph.getNode(id)).toBe(node)
    expect(allOf(resumed.graph, 'COMPONENT')).toHaveLength(3)
    const instanceId = new Map(resumed.checkpoint().sources).get(idOf(placed)) ?? ''
    const [shown] = resumed.graph.getChildren(instanceId)
    expect(shown.type).toBe('INSTANCE')
    expect(resumed.graph.getChildren(shown.id)[0].text).toBe('New')
  })
})

/** Writes another text in the badge, for its instances to follow. */
function changeBadge(graph: SceneGraph, badgeId: string) {
  graph.updateNode(graph.getChildren(badgeId)[0].id, { text: 'Changed' })
  graph.syncInstances(badgeId)
}
