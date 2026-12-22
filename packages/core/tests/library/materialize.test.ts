import { describe, expect, test } from 'bun:test'

import { assetHash, libraryDocument, publishKit } from '#core-tests/helpers/library'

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

/** A Button in two sizes, the small one with an Icon. */
const buttonSizes = libraryDocument((doc) => {
  const icon = doc.component({ name: 'Icon' })
  const { variants } = doc.sizes({ name: 'Button' }, ['Small', 'Large'])
  doc.instance(icon.id, {}, variants[0].id)
})

describe('bringing an asset into a document', () => {
  test('copies the set and what it uses to a hidden page, locked and marked with its origin', async () => {
    const revision = await publishKit(buttonSizes)
    const { revisionId } = revision.manifest
    const graph = new SceneGraph()
    const inserted = materializeLibraryAsset(graph, revision, 'button')
    expect(inserted.created).toBe(true)
    expect([graph.getPages().length, graph.getPages(true).length]).toEqual([1, 2])
    expect(graph.enabledLibraries.get('kit')).toEqual({
      libraryId: 'kit',
      revisionId,
      enabled: true
    })

    const set = graph.getNode(inserted.componentSetId ?? '')
    expect(set).toMatchObject({
      locked: true,
      librarySource: { identity: { libraryId: 'kit', assetKey: 'button', revisionId } }
    })
    const variants = graph.getChildren(set?.id ?? '')
    expect(variants.map((variant) => variant.librarySource?.readOnly)).toEqual([true, true])

    const [page] = graph.getPages()
    const instance = graph.createInstance(inserted.componentId, page.id)
    expect(instance?.componentId).toBe(variants[0].id)
    const [icon] = graph.getChildren(instance?.id ?? '')
    expect(graph.getNode(icon.componentId ?? '')?.name).toBe('Icon')
  })

  test('uses the copy the document has already', async () => {
    const revision = await publishKit(buttonSizes)
    const graph = new SceneGraph()
    const inserted = materializeLibraryAsset(graph, revision, 'button')
    const layers = graph.nodeCount
    expect(materializeLibraryAsset(graph, revision, 'button')).toEqual({
      ...inserted,
      created: false
    })
    expect(graph.nodeCount).toBe(layers)
  })
})

describe('plugin content of an asset', () => {
  const onOff: Behaviour = {
    ...emptyBehaviour('switch'),
    booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } }
  }
  const theme = { pluginId: 'tokens-studio', key: 'theme', value: 'dark' }

  const publishSwitch = (behaviour: Behaviour) => {
    const { graph } = libraryDocument((doc) => {
      const { set } = doc.sizes({ name: 'Switch' }, ['Off', 'On'])
      const elsewhere = pluginDataEntry(KALKA_PLUGIN_DATA.librarySource, {
        identity: { libraryId: 'elsewhere', assetKey: 'switch', revisionId: 'old' },
        sourceNodeId: null,
        readOnly: true
      })
      const pluginData = [...withBehaviour(set, behaviour), theme, elsewhere]
      doc.graph.updateNode(set.id, { pluginData })
    })
    return createLibraryRevision({ libraryId: 'controls', name: 'Controls', graph })
  }

  test('a control keeps its behaviour and the data of plugins, but not where it was from', async () => {
    const graph = new SceneGraph()
    const inserted = materializeLibraryAsset(graph, await publishSwitch(onOff), 'switch')
    const set = graph.getNode(inserted.componentSetId ?? '')
    if (!set) throw new Error('The switch was not inserted')
    expect(readBehaviour(set)).toEqual(onOff)
    expect(set.pluginData).toContainEqual(theme)
    const source = KALKA_PLUGIN_DATA.librarySource.key
    expect(set.pluginData.filter((entry) => entry.key === source)).toEqual([])
  })

  test('another behaviour makes another version of the asset, so its update is offered', async () => {
    const hashWith = async (behaviour: Behaviour) =>
      assetHash(await publishSwitch(behaviour), 'switch')
    const hash = await hashWith(onOff)
    expect(await hashWith(structuredClone(onOff))).toBe(hash)
    expect(await hashWith({ ...onOff, kind: 'toggle' })).not.toBe(hash)
  })
})
