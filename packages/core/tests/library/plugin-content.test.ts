import { expect, test } from 'bun:test'

import { createLibraryRevision, materializeLibraryAsset } from '@kalka/core/library'
import {
  emptyBehaviour,
  KALKA_PLUGIN_DATA,
  pluginDataEntry,
  readBehaviour,
  SceneGraph,
  withBehaviour,
  type Behaviour
} from '@kalka/scene-graph'

const ASSET = 'lamp'
const { librarySource } = KALKA_PLUGIN_DATA
/** What another plugin wrote on the component. */
const FOREIGN = { pluginId: 'handoff-notes', key: 'status', value: 'approved' }
const SWITCH: Behaviour = {
  ...emptyBehaviour('switch'),
  booleans: { value: { propertyId: 'power', on: 'Lit', off: 'Dark' } }
}

/** Publishes a set of two variants that does this. It once came from another library itself. */
function publish(behaviour: Behaviour) {
  const graph = new SceneGraph()
  const variantOptions = ['Dark', 'Lit']
  const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, {
    name: 'Lamp',
    componentKey: ASSET,
    componentPropertyDefinitions: [
      { id: 'power', name: 'Power', type: 'VARIANT', defaultValue: 'Dark', variantOptions }
    ]
  })
  for (const power of variantOptions) {
    const values = { componentPropertyValues: { Power: power } }
    const names = { name: `Power=${power}`, componentKey: `${ASSET}-${power}` }
    graph.createNode('COMPONENT', set.id, { ...names, ...values })
  }
  const origin = pluginDataEntry(librarySource, {
    identity: { libraryId: 'another', assetKey: ASSET, revisionId: 'first' },
    sourceNodeId: null,
    readOnly: true
  })
  graph.updateNode(set.id, { pluginData: [...withBehaviour(set, behaviour), FOREIGN, origin] })
  return createLibraryRevision({ libraryId: 'lights', name: 'Lights', graph })
}

test('a component from a library does what it did, and keeps what other plugins wrote', async () => {
  const graph = new SceneGraph()
  const { componentSetId } = materializeLibraryAsset(graph, await publish(SWITCH), ASSET)
  const set = componentSetId ? graph.getNode(componentSetId) : undefined
  if (!set) throw new Error('The component was not added')

  expect(readBehaviour(set)).toEqual(SWITCH)
  expect(set.pluginData).toContainEqual(FOREIGN)
  // Where the published component came from does not concern who uses it.
  expect(set.pluginData.filter(({ key }) => key === librarySource.key)).toEqual([])
})

test('a component that does something else is an update', async () => {
  const contentOf = async (behaviour: Behaviour) => {
    const { manifest } = await publish(behaviour)
    return manifest.assets.find(({ key }) => key === ASSET)?.contentHash
  }
  const published = await contentOf(SWITCH)

  expect(published).toBeString()
  expect(await contentOf(structuredClone(SWITCH))).toBe(published)
  expect(await contentOf({ ...SWITCH, kind: 'toggle' })).not.toBe(published)
})
