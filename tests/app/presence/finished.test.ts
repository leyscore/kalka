import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test'

import { nextTick } from 'vue'

import { SceneGraph } from '@kalka/scene-graph'

import { createEditorStore, type EditorStore } from '@/app/editor/session'
import { recordLayerActivity } from '@/app/presence/activity'
import {
  agentWorkEnded,
  agentWorkResumed,
  clearFinishedWork,
  finishedWork,
  markReviewed
} from '@/app/presence/finished'
import { addAgent } from '@/app/presence/registry'

let store: EditorStore

beforeEach(() => {
  store = createEditorStore(new SceneGraph())
})

afterEach(() => {
  store.preparationController.dispose()
  setSystemTime()
})

function screen(name: string) {
  const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
    name,
    width: 400,
    height: 300
  })
  const heading = store.graph.createNode('TEXT', frame.id, { name: 'Heading', text: 'Hi' })
  return { frame, heading }
}

describe('work agents finished', () => {
  test('an agent whose work ends leaves the screens it wrote to review', () => {
    const work = finishedWork(store)
    const fern = addAgent(store, 'chat')
    const before = screen('Before')
    recordLayerActivity(store, fern, 'write', [before.frame.id])
    agentWorkEnded(store, fern)
    clearFinishedWork(store)

    const pricing = screen('Pricing')
    const about = screen('About')
    recordLayerActivity(store, fern, 'write', [pricing.heading.id, about.frame.id])
    agentWorkEnded(store, fern)

    expect(work.value).toHaveLength(1)
    expect(work.value[0]).toMatchObject({
      agentName: fern.name,
      pageId: store.state.currentPageId,
      // Written layers count as their screen, and what it wrote before this reply does not count.
      nodeIds: [pricing.frame.id, about.frame.id]
    })
  })

  test('a reply that wrote nothing leaves nothing to review', () => {
    const work = finishedWork(store)
    const fern = addAgent(store, 'mcp')
    agentWorkEnded(store, fern)
    expect(work.value).toEqual([])
  })

  test('selecting a screen reviews it, and a later finish moves a screen to the newest entry', async () => {
    const work = finishedWork(store)
    const fern = addAgent(store, 'chat')
    const ash = addAgent(store, 'mcp')
    const home = screen('Home')
    const pricing = screen('Pricing')

    recordLayerActivity(store, fern, 'write', [home.frame.id, pricing.frame.id])
    agentWorkEnded(store, fern)
    recordLayerActivity(store, ash, 'write', [pricing.heading.id])
    agentWorkEnded(store, ash)

    expect(work.value.map((entry) => [entry.agentName, entry.nodeIds])).toEqual([
      [fern.name, [home.frame.id]],
      [ash.name, [pricing.frame.id]]
    ])

    store.select([home.frame.id])
    await nextTick()
    expect(work.value.map((entry) => entry.agentName)).toEqual([ash.name])
    markReviewed(store, [pricing.frame.id])
    expect(work.value).toEqual([])
  })

  test('everything can be dismissed at once', () => {
    const work = finishedWork(store)
    const fern = addAgent(store, 'chat')
    recordLayerActivity(store, fern, 'write', [screen('Home').frame.id])
    agentWorkEnded(store, fern)
    expect(work.value).toHaveLength(1)
    clearFinishedWork(store)
    expect(work.value).toEqual([])
  })

  test('an agent only at rest has finished nothing', () => {
    const work = finishedWork(store)
    const fern = addAgent(store, 'mcp')
    fern.update({ status: 'editing' })
    recordLayerActivity(store, fern, 'write', [screen('Home').frame.id])
    fern.update({ status: 'idle' })
    expect(work.value).toEqual([])
  })

  test('an agent that goes on takes back what it finished, and ends with all of it', () => {
    const work = finishedWork(store)
    const fern = addAgent(store, 'mcp')
    const [home, pricing] = [screen('Home'), screen('Pricing')]
    recordLayerActivity(store, fern, 'write', [home.frame.id])
    agentWorkEnded(store, fern)
    agentWorkResumed(store, fern)
    expect(work.value).toEqual([])
    setSystemTime(Date.now() + 1000)
    recordLayerActivity(store, fern, 'write', [pricing.frame.id])
    agentWorkEnded(store, fern)
    expect(work.value.map(({ nodeIds }) => nodeIds)).toEqual([[home.frame.id, pricing.frame.id]])
  })
})
