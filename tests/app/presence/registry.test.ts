import 'fake-indexeddb/auto'
import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { uniqWith } from 'es-toolkit'
import { isEqual } from 'es-toolkit/predicate'

import { addAgent, presenceByPage, renameAgent, setOwnerColor } from '@/app/presence/registry'
import type { AgentPresence } from '@/app/presence/types'

import { closeDocuments, openDocument, RED } from '#tests/helpers/collab/around'

afterEach(closeDocuments)

const fern: AgentPresence = { id: 'fern', name: 'Fern', kind: 'chat', status: 'editing' }

describe('cursors', () => {
  test('are those of the page on screen, people first with their color', async () => {
    const { store, here, there, agent, people } = openDocument()
    const ours = agent({ x: 5, y: 6, pageId: there })
    people({
      clientId: 3,
      cursor: { x: 1, y: 2, pageId: here },
      agents: [{ ...fern, status: 'thinking', cursor: { x: 3, y: 4, pageId: here } }]
    })
    setOwnerColor(store, { ...RED, g: 1 })
    expect(store.state.presenceCursors).toMatchObject([
      { id: 'person:3', kind: 'person', name: 'Ana', color: RED, x: 1, y: 2 },
      { id: 'agent:fern', kind: 'agent', name: 'Fern', color: RED, x: 3, y: 4 }
    ])
    await store.switchPage(there)
    expect(store.state.presenceCursors).toMatchObject([
      { id: `agent:${ours.id}`, name: ours.name, color: { ...RED, g: 1 }, x: 5, y: 6 }
    ])
  })

  test('go where their agent goes, and away when it rests', () => {
    const { store, agent, goTo, rest } = openDocument()
    const ours = agent({ x: 5, y: 6 })
    goTo(ours, { x: 50, y: 60 })
    expect(store.state.presenceCursors).toMatchObject([{ x: 50, y: 60 }])
    rest(ours)
    expect(store.state.presenceCursors).toEqual([])
  })

  test('say only the name, and tell our agents apart by color once there are several', () => {
    const { store, agent } = openDocument()
    setOwnerColor(store, RED)
    const agents = [agent(), agent(), agent()]
    agents[1].update({ note: 'Drawing the footer' })
    const cursors = store.state.presenceCursors
    expect(cursors.map(({ name }) => name)).toEqual(agents.map(({ name }) => name))
    const colors = cursors.map(({ color }) => color)
    expect(colors[0]).toEqual(RED)
    expect(uniqWith(colors, isEqual)).toHaveLength(3)
  })
})

describe('the name of an agent', () => {
  test('is Pebble for the first, and one of its own for each other', () => {
    const { agent } = openDocument()
    const names = Array.from({ length: 5 }, () => agent().name)
    expect(names[0]).toBe('Pebble')
    expect(new Set(names).size).toBe(5)
  })

  test("is not one that someone else's agent has", () => {
    const { store, people } = openDocument()
    people({ clientId: 4, agents: [{ ...fern, name: 'Pebble' }] })
    expect(addAgent(store, 'chat').name).not.toBe('Pebble')
  })

  test('can be changed for another, but not for none', () => {
    const { store, agent } = openDocument()
    const ours = agent()
    for (const typed of ['  Juniper ', '   ']) renameAgent(store, ours.id, typed)
    expect(ours.name).toBe('Juniper')
    expect(store.state.presenceCursors).toMatchObject([{ name: 'Juniper' }])
  })
})

test('each page lists who is on it, an agent as soon as it knows its page', () => {
  const { store, here, there, people } = openDocument()
  const at = { x: 0, y: 0, pageId: here }
  people(
    { clientId: 4, cursor: at },
    // Two people can have one name, and are still two; an agent at rest is on no page.
    { clientId: 5, cursor: at, agents: [{ ...fern, status: 'idle', pageId: there }] }
  )
  const ours = addAgent(store, 'chat')
  ours.update({ status: 'thinking', pageId: there })
  const pages = presenceByPage(store)
  expect(pages.get(here)?.map(({ id, name }) => [id, name])).toEqual([
    ['person:4', 'Ana'],
    ['person:5', 'Ana']
  ])
  expect(pages.get(there)).toMatchObject([
    { id: `agent:${ours.id}`, kind: 'agent', name: ours.name }
  ])
})

describe('following someone', () => {
  test('puts them in the middle of the view, on their page, wherever they go', async () => {
    const { there, agent, goTo, followAgent, center, arrival } = openDocument()
    const ours = agent({ x: 300, y: 200, pageId: there })
    const arrived = arrival()
    followAgent(ours)
    expect(await arrived).toBe(there)
    expect(center()).toEqual({ x: 300, y: 200 })
    goTo(ours, { x: 500, y: 100, pageId: there })
    expect(center()).toEqual({ x: 500, y: 100 })
  })

  test('shows a person as close as they look, once they point at something', () => {
    const { store, here, people, followPerson, followed, center, label } = openDocument()
    people({ clientId: 4 })
    followPerson(4)
    expect(followed()).toBe(4)
    expect(label()).toEqual({
      id: 'person:4',
      kind: 'person',
      name: 'Ana',
      color: RED,
      auto: false
    })
    people({ clientId: 4, cursor: { x: 40, y: 50, pageId: here, zoom: 2 } })
    expect(store.state.zoom).toBe(2)
    expect(center()).toEqual({ x: 40, y: 50 })
  })

  test('says whose agent it is', () => {
    const { here, people, followAgent, label } = openDocument()
    people({ clientId: 4, agents: [{ ...fern, cursor: { x: 1, y: 1, pageId: here } }] })
    followAgent(fern)
    expect(label()).toMatchObject({ kind: 'agent', name: 'Fern', owner: 'Ana', color: RED })
  })

  test('lasts while an agent rests, and ends when who is followed leaves', () => {
    const { agent, rest, people, followAgent, followPerson, followed } = openDocument()
    const ours = agent()
    followAgent(ours)
    rest(ours)
    expect(followed()).toBe(ours.id)
    ours.remove()
    expect(followed()).toBeNull()
    people({ clientId: 4 })
    followPerson(4)
    people()
    expect(followed()).toBeNull()
  })
})

describe('following ends when the person goes their own way', () => {
  /** What the person does, and whether they still follow an agent and a person after it. */
  test.each([
    ['another page', 'page', false, false],
    ['closer', 'zoom', true, false],
    ['elsewhere on the page', 'pan', false, false]
  ] as const)('looking %s', async (_, does, stillAgent, stillPerson) => {
    const { store, here, there, agent, people, ...around } = openDocument()
    const look = async () => {
      if (does === 'page') await store.switchPage(there)
      else if (does === 'zoom') store.applyZoom(-100, 960, 540)
      else store.pan(120, 0)
    }
    const ours = agent()
    around.followAgent(ours)
    await look()
    expect(around.followed()).toBe(stillAgent ? ours.id : null)

    await store.switchPage(here)
    ours.remove()
    people({ clientId: 4, cursor: { x: 40, y: 50, pageId: here, zoom: 1 } })
    around.followPerson(4)
    people({ clientId: 4, cursor: { x: 60, y: 70, pageId: here, zoom: 1 } })
    expect(around.followed()).toBe(4)
    await look()
    expect(around.followed()).toBe(stillPerson ? 4 : null)
  })

  test('leaving the page of an agent at rest', async () => {
    const { store, there, agent, rest, followAgent, followed } = openDocument()
    const ours = agent()
    rest(ours)
    followAgent(ours)
    await store.switchPage(there)
    expect(followed()).toBeNull()
  })
})

describe('on the way to the page of who is followed', () => {
  function onTheWay() {
    const around = openDocument()
    const switches = spyOn(around.store, 'switchPage')
    const arrived = around.arrival(around.there)
    const ours = around.agent({ pageId: around.there })
    around.followAgent(ours)
    return { ...around, ours, arrived, switches }
  }

  test('the page is asked for once, however much they move on it', async () => {
    const { store, there, ours, goTo, arrived, switches } = onTheWay()
    for (const x of [20, 30, 40]) goTo(ours, { x, pageId: there })
    await arrived
    expect(store.state.currentPageId).toBe(there)
    expect(switches.mock.calls).toEqual([[there]])
  })

  test('they can go on to a third page, and are still followed', async () => {
    const { store, ours, goTo, followed, arrival } = onTheWay()
    const third = store.graph.addPage('Third').id
    const arrived = arrival(third)
    goTo(ours, { pageId: third })
    await arrived
    expect([store.state.currentPageId, followed()]).toEqual([third, ours.id])
  })

  test.each(['stop', 'zoom'] as const)('the person can stay: %s', async (how) => {
    const { store, here, followed, stopFollowing } = onTheWay()
    if (how === 'stop') stopFollowing()
    else store.applyZoom(-100, 960, 540)
    expect(followed()).toBeNull()
    for (let turn = 0; turn < 20; turn++) await Bun.sleep(1)
    expect(store.state.currentPageId).toBe(here)
  })

  test('a page this document does not have yet is waited for', () => {
    const { store, people, followPerson, followed } = openDocument()
    const switches = spyOn(store, 'switchPage')
    people({ clientId: 4, cursor: { x: 1, y: 1, pageId: 'not-here-yet', zoom: 1 } })
    followPerson(4)
    expect(switches).not.toHaveBeenCalled()
    expect(followed()).toBe(4)
  })
})
