import { describe, expect, test } from 'bun:test'

import * as Y from 'yjs'

import { createGraphPeer, type GraphPeer } from '#core/collab/peer'

/** A room with a document: the first peer shares a page holding a frame with a text. */
async function sharedRoom() {
  const host = createGraphPeer()
  const page = host.graph.getPages()[0]
  const frame = host.graph.createNode('FRAME', page.id, {
    name: 'Accueil',
    width: 400,
    height: 300
  })
  host.graph.createNode('TEXT', frame.id, { name: 'Titre', text: 'Boulangerie' })
  host.share()
  await host.flush()
  return { host, frameId: frame.id, state: Y.encodeStateAsUpdateV2(host.ydoc) }
}

function names(peer: GraphPeer, parentId: string): string[] {
  return (peer.graph.getNode(parentId)?.childIds ?? []).map(
    (id) => peer.graph.getNode(id)?.name ?? ''
  )
}

describe('graph peer', () => {
  test('takes the room’s document from its saved state', async () => {
    const { host, frameId, state } = await sharedRoom()
    const agent = createGraphPeer()
    agent.receive(state)
    expect(agent.graph.rootId).toBe(host.graph.rootId)
    expect(agent.graph.getNode(frameId)?.name).toBe('Accueil')
    expect(names(agent, frameId)).toEqual(['Titre'])
  })

  test('sends its edits as one update the other peers apply', async () => {
    const { host, frameId, state } = await sharedRoom()
    const agent = createGraphPeer()
    agent.receive(state)
    await agent.flush()

    agent.graph.updateNode(frameId, { name: 'Accueil v2' })
    agent.graph.createNode('FRAME', frameId, { name: 'Commander' })
    const update = await agent.flush()
    expect(update).not.toBeNull()
    host.receive(update ?? new Uint8Array())

    expect(host.graph.getNode(frameId)?.name).toBe('Accueil v2')
    expect(names(host, frameId)).toEqual(['Titre', 'Commander'])
    expect(await agent.flush()).toBeNull()
  })

  test('applies other peers’ edits without sending them back', async () => {
    const { host, frameId, state } = await sharedRoom()
    const agent = createGraphPeer()
    agent.receive(state)
    await agent.flush()

    const before = Y.encodeStateVector(host.ydoc)
    host.graph.updateNode(frameId, { name: 'Renamed by a member' })
    await host.flush()
    agent.receive(Y.encodeStateAsUpdateV2(host.ydoc, before))

    expect(agent.graph.getNode(frameId)?.name).toBe('Renamed by a member')
    expect(await agent.flush()).toBeNull()
  })

  test('shares variables both ways', async () => {
    const { host, state } = await sharedRoom()
    const agent = createGraphPeer()
    agent.receive(state)
    await agent.flush()

    const collection = agent.graph.createCollection('Couleurs')
    agent.graph.createVariable('Farine', 'COLOR', collection.id, {
      r: 1,
      g: 0.96,
      b: 0.9,
      a: 1
    })
    host.receive((await agent.flush()) ?? new Uint8Array())
    const farine = [...host.graph.variables.values()].find((variable) => variable.name === 'Farine')
    expect(farine?.collectionId).toBe(collection.id)
  })
})
