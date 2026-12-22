import { describe, expect, test } from 'bun:test'

import { LibraryDocument, libraryDocument, publishTwice } from '#core-tests/helpers/library'

import {
  materializeLibraryAsset,
  planOutdatedLibraryInstances,
  summarizeLibraryUpdate
} from '@kalka/core/library'

const button = (sizes: string[], label: string) =>
  libraryDocument((doc) => {
    const { variants } = doc.sizes({ name: 'Button' }, sizes)
    for (const variant of variants) doc.text(variant.id, label)
  })
const buttonAndCard = (width: number) =>
  libraryDocument((doc) => {
    doc.component({ name: 'Button', width })
    doc.component({ name: 'Card', width: 200 })
  })

describe('moving a library from one revision to the next', () => {
  for (const { title, sizes, to } of [
    { title: 'an instance keeps its variant', sizes: ['Small', 'Large'], to: 'Large' },
    {
      title: 'an instance of a variant that is gone gets the first one',
      sizes: ['Small'],
      to: 'Small'
    }
  ])
    test(title, async () => {
      const { first, latest } = await publishTwice(
        button(['Small', 'Large'], 'Old'),
        button(sizes, 'New')
      )
      expect(summarizeLibraryUpdate(first, latest)).toMatchObject({
        libraryId: 'kit',
        currentRevisionId: first.manifest.revisionId,
        latestRevisionId: latest.manifest.revisionId,
        changes: [{ kind: 'modified', asset: { key: 'button' } }]
      })

      const consumer = new LibraryDocument()
      const { componentSetId } = materializeLibraryAsset(consumer.graph, first, 'button')
      const [, large] = consumer.graph.getChildren(componentSetId ?? '')
      const { id: instanceId } = consumer.instance(large.id)
      materializeLibraryAsset(consumer.graph, latest, 'button')
      const moves = planOutdatedLibraryInstances(consumer.graph, latest)
      const fallback = to !== 'Large'
      expect(moves).toMatchObject([{ instanceId, previousComponentId: large.id, fallback }])
      expect(consumer.graph.getNode(moves[0].componentId)).toMatchObject({
        componentPropertyValues: { Size: to }
      })
    })

  test('there is nothing to say between a revision and itself, or another library', async () => {
    const { first, latest } = await publishTwice(buttonAndCard(80), buttonAndCard(120))
    expect(summarizeLibraryUpdate(first, first)).toBeNull()
    const elsewhere = { ...latest, manifest: { ...latest.manifest, libraryId: 'other' } }
    expect(() => summarizeLibraryUpdate(first, elsewhere)).toThrow('different libraries')
  })
})

describe('moving outdated instances', () => {
  async function setup() {
    const { first, latest } = await publishTwice(buttonAndCard(80), buttonAndCard(120))
    const consumer = new LibraryDocument()
    const { graph } = consumer
    const shown = materializeLibraryAsset(graph, first, 'button').componentId
    const card = materializeLibraryAsset(graph, first, 'card').componentId
    const here = consumer.instance(shown).id
    const alsoHere = consumer.instance(shown).id
    const onNextPage = consumer.instance(shown, {}, graph.addPage('Next').id).id
    const cardHere = consumer.instance(card).id
    materializeLibraryAsset(graph, latest, 'button')
    const componentOf = (id: string) => graph.getNode(id)?.componentId
    return { graph, latest, shown, card, here, alsoHere, onNextPage, cardHere, componentOf }
  }

  test('only the instances asked for move, and they can move back', async () => {
    const { graph, latest, shown, card, componentOf, ...ids } = await setup()
    const moves = planOutdatedLibraryInstances(
      graph,
      latest,
      new Set(['button']),
      new Set([ids.here])
    )
    expect(moves.map((move) => move.instanceId)).toEqual([ids.here])
    const [{ instanceId, componentId, previousComponentId }] = moves
    graph.swapInstanceComponent(instanceId, componentId)
    expect(componentOf(ids.here)).not.toBe(shown)
    expect([ids.alsoHere, ids.onNextPage].map(componentOf)).toEqual([shown, shown])
    expect(componentOf(ids.cardHere)).toBe(card)
    graph.swapInstanceComponent(instanceId, previousComponentId)
    expect(componentOf(ids.here)).toBe(shown)
  })

  test('instances of several revisions live together, and only the old ones are planned', async () => {
    const { graph, latest, here, alsoHere, onNextPage } = await setup()
    const planned = () => planOutdatedLibraryInstances(graph, latest)
    const [move] = planned()
    // The document has no new version of the card yet, so its instance is not planned.
    expect(planned().map((item) => item.instanceId)).toEqual([here, alsoHere, onNextPage])
    graph.swapInstanceComponent(move.instanceId, move.componentId)
    expect(planned().map((item) => item.instanceId)).toEqual([alsoHere, onNextPage])
  })
})
