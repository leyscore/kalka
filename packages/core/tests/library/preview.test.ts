import { describe, expect, test } from 'bun:test'

import { LibraryDocument, libraryDocument, publishTwice } from '#core-tests/helpers/library'

import { createLibraryUpdatePreview, materializeLibraryAsset } from '@kalka/core/library'
import type { ComponentPropertyType, SceneNode } from '@kalka/scene-graph'

/** Previews the update of an instance of `assetKey` between two states of a library. */
async function previewUpdate(
  before: LibraryDocument,
  after: LibraryDocument,
  assetKey: string,
  assignments: Record<string, string> = {}
) {
  const { first, latest } = await publishTwice(before, after)
  const consumer = new LibraryDocument()
  const { componentId } = materializeLibraryAsset(consumer.graph, first, assetKey)
  const { id } = consumer.graph.createNode('INSTANCE', consumer.pageId, {
    componentId,
    componentPropertyAssignments: assignments
  })
  const state = () =>
    structuredClone([[...consumer.graph.nodeEntries()], [...consumer.graph.enabledLibraries]])
  const untouched = state()
  const { graph, currentNodeId, updatedNodeId, fallback } = createLibraryUpdatePreview(
    consumer.graph,
    id,
    latest
  )
  // Comparing must leave the document as it was, whatever is compared.
  expect(state()).toEqual(untouched)

  const side = (instanceId: string) => {
    const instance = graph.getNode(instanceId)
    return {
      instance,
      component: graph.getNode(instance?.componentId ?? ''),
      child: graph.getChildren(instanceId).at(0)
    }
  }
  return { graph, consumer, fallback, current: side(currentNodeId), updated: side(updatedNodeId) }
}

/** A Button in one size, with a label that can be changed. */
const labelled = (label: string, size = 'Small') =>
  libraryDocument((doc) => {
    const { set, variants } = doc.sizes({ name: 'Button' }, [size])
    doc.text(variants[0].id, label, {
      componentPropertyReferences: [{ propertyId: 'label', field: 'TEXT' }]
    })
    doc.graph.updateNode(set.id, {
      componentPropertyDefinitions: [
        { id: 'label', name: 'Label', type: 'TEXT', defaultValue: label }
      ]
    })
  })

/** A Card with one layer that a property controls. */
const card = (
  type: ComponentPropertyType,
  defaultValue: string,
  addLayer: (doc: LibraryDocument, cardId: string) => SceneNode,
  field: 'VISIBLE' | 'INSTANCE_SWAP'
) =>
  libraryDocument((doc) => {
    for (const name of ['Star', 'Moon']) doc.component({ name, width: 40, height: 40 })
    const { id } = doc.component({
      name: 'Card',
      componentPropertyDefinitions: [{ id: 'content', name: 'Content', type, defaultValue }]
    })
    doc.graph.updateNode(addLayer(doc, id).id, {
      componentPropertyReferences: [{ propertyId: 'content', field }]
    })
  })
const cardWithBox = () =>
  card(
    'BOOLEAN',
    'true',
    (doc, id) => doc.graph.createNode('RECTANGLE', id, { name: 'Box' }),
    'VISIBLE'
  )
const cardWithIcon = () =>
  card(
    'INSTANCE_SWAP',
    'star',
    (doc, id) => doc.instance(doc.byKey('star').id, { name: 'Picture' }, id),
    'INSTANCE_SWAP'
  )

describe('comparing an instance with its update', () => {
  test('shows both with the same variant and the text the person wrote', async () => {
    const { fallback, current, updated } = await previewUpdate(
      labelled('Old'),
      labelled('New'),
      'button',
      { label: 'Buy now' }
    )
    expect(fallback).toBe(false)
    for (const { instance, component, child } of [current, updated]) {
      expect(instance?.type).toBe('INSTANCE')
      expect(component?.componentPropertyValues).toEqual({ Size: 'Small' })
      expect(child?.text).toBe('Buy now')
    }
    expect(updated.component?.id).not.toBe(current.component?.id)
  })

  test('says so when the variant is gone, and shows the first one with what still applies', async () => {
    const { fallback, updated } = await previewUpdate(
      labelled('Old'),
      labelled('New', 'Large'),
      'button',
      { label: 'Buy now' }
    )
    expect(fallback).toBe(true)
    expect(updated.component?.componentPropertyValues).toEqual({ Size: 'Large' })
    expect(updated.child?.text).toBe('Buy now')
  })

  test('hides on both sides a layer the instance hides', async () => {
    const { current, updated } = await previewUpdate(cardWithBox(), cardWithBox(), 'card', {
      content: 'false'
    })
    expect([current.child?.visible, updated.child?.visible]).toEqual([false, false])
  })

  test('shows the component a nested instance was swapped for', async () => {
    const { graph, updated } = await previewUpdate(cardWithIcon(), cardWithIcon(), 'card', {
      content: 'moon'
    })
    expect(graph.getNode(updated.child?.componentId ?? '')?.name).toBe('Moon')
  })

  test('has its own copy of the components nested in the current version', async () => {
    const { graph, consumer, current } = await previewUpdate(cardWithIcon(), cardWithIcon(), 'card')
    const inCard = graph.getNode(current.child?.componentId ?? '')
    expect(inCard?.name).toBe('Picture')
    const star = graph.getNode(inCard?.componentId ?? '')
    expect(star).toMatchObject({ name: 'Star', parentId: graph.getPages()[0].id })
    expect(consumer.graph.hasNode(inCard?.id ?? '')).toBe(false)
  })
})
