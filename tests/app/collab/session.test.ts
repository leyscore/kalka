import { afterEach, describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { openRoomSession } from '@/app/collab/session'
import { createEditorStore } from '@/app/editor/session'
import { presenceOf } from '@/app/presence/registry'

import { createMemoryRooms } from '#tests/helpers/collab/memory-transport'
import { layersByPage, openSiteOnFirstPage, SITE_LAYERS } from '#tests/helpers/fig/site'

const cleanUp: (() => void)[] = []
afterEach(() => {
  for (const undo of cleanUp.splice(0).toReversed()) undo()
})

/** People who open tabs on rooms of one network. */
function network() {
  const { join: joinRoom, settle } = createMemoryRooms()

  function openTab(room: string, joined: boolean, name = 'Untitled') {
    const store = createEditorStore(new SceneGraph())
    store.state.documentName = name
    const session = openRoomSession({
      roomId: room.repeat(32),
      store,
      joined,
      joinRoom,
      openSavedCopy: () => ({ whenSynced: Promise.resolve(), destroy: () => undefined })
    })
    cleanUp.push(
      () => store.preparationController.dispose(),
      () => session.dispose()
    )
    return {
      session,
      store,
      status: () => session.status.value,
      peers: () => session.peers.value,
      has: (id: string) => store.graph.hasNode(id),
      draw: (id: string) =>
        void store.graph.createNode('RECTANGLE', store.graph.getPages()[0].id, { id }),
      point: (x: number) => session.updateCursor(x, 0, store.graph.getPages()[0].id)
    }
  }
  return {
    settle,
    join: (room: string) => openTab(room, true),
    /** Shares a document, once `prepare` has put something in it. */
    share(room: string, name?: string, prepare?: (tab: ReturnType<typeof openTab>) => void) {
      const tab = openTab(room, false, name)
      prepare?.(tab)
      tab.session.shareDocument()
      return tab
    }
  }
}

describe('a shared document', () => {
  test('opens for who joins, by its name', async () => {
    const { share, join, settle } = network()
    const host = share('a', 'Shop', ({ draw }) => draw('card'))
    const guest = join('a')
    expect(guest.status()).toBe('connecting')
    await settle()
    expect([host.status(), guest.status()]).toEqual(['live', 'live'])
    expect(guest.store.graph.rootId).toBe(host.store.graph.rootId)
    expect(guest.has('card')).toBe(true)
    expect(guest.store.state.documentName).toBe('Shop')
  })

  test('arrives with the pages its .fig has and nobody opened yet', async () => {
    const { share, join, settle } = network()
    const site = await openSiteOnFirstPage()
    share('a', 'Site', ({ store }) => store.replaceGraph(site))
    const guest = join('a')
    await settle()
    await settle()
    expect(layersByPage(guest.store.graph)).toEqual(SITE_LAYERS)
  })

  test('is drawn in by both, even a file opened in the tab since', async () => {
    const { share, join, settle } = network()
    const host = share('a', 'Shop', ({ store }) => store.replaceGraph(new SceneGraph()))
    const guest = join('a')
    await settle()
    host.draw('by-host')
    guest.draw('by-guest')
    await settle()
    for (const { has } of [host, guest])
      expect([has('by-host'), has('by-guest')]).toEqual([true, true])
  })

  test('is waited for until someone brings it', async () => {
    const { share, join, settle } = network()
    const [guest, other] = [join('a'), join('a')]
    guest.draw('early')
    await settle()
    expect([guest.status(), other.status()]).toEqual(['waiting', 'waiting'])
    expect(guest.session.hasDocument.value).toBe(false)
    expect(guest.peers().map(({ hasFile }) => hasFile)).toEqual([false])

    const host = share('a')
    await settle()
    expect([guest.status(), other.status()]).toEqual(['live', 'live'])
    expect(other.peers().map(({ hasFile }) => hasFile)).toEqual([true, true])
    // What was drawn while waiting was in another document, and stays out of this one.
    expect(host.has('early')).toBe(false)
  })
})

test('two rooms know nothing of each other', async () => {
  const { share, join, settle } = network()
  const [hostA, hostB] = [share('a'), share('b')]
  const [guestA, guestB] = [join('a'), join('b')]
  await settle()
  guestA.draw('in-a')
  guestA.point(10)
  await settle()
  expect([hostA, hostB, guestB].map(({ has }) => has('in-a'))).toEqual([true, false, false])
  expect(hostA.peers().map(({ cursor }) => cursor?.x)).toEqual([10])
  expect(hostB.peers().map(({ cursor }) => cursor)).toEqual([undefined])
  expect(guestB.status()).toBe('live')
})

test('a room that was left changes nothing any more', async () => {
  const { share, join, settle } = network()
  const host = share('a')
  const guest = join('a')
  await settle()
  expect(guest.peers()).toHaveLength(1)
  guest.session.dispose()
  host.draw('later')
  host.point(10)
  await settle()
  expect(guest.has('later')).toBe(false)
  expect([guest.peers(), presenceOf(guest.store).peers.value]).toEqual([[], []])
})
