import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { createToolLoopTransport } from '@/app/ai/chat/tool-loop'
import { currentQuestions } from '@/app/ai/questions/queue'
import { currentRun, dropLane, endRun, markRunPreview, runPageId, startRun } from '@/app/ai/tools'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { markRunWork, runUndoEntries } from '@/app/ai/tools/run'
import type { EditorStore } from '@/app/editor/active-store'
import { markWorking } from '@/app/presence/activity'
import { addAgent, presenceOf } from '@/app/presence/registry'
import { appPreferences } from '@/app/settings/preferences/store'

import { expectDefined } from '#tests/helpers/assert'
import { openAgentDocument, type AgentDocument } from '#tests/helpers/chat/agent-document'
import {
  calls,
  readToEnd,
  playedModel,
  scriptedModel,
  send
} from '#tests/helpers/chat/scripted-model'

let document: AgentDocument
let store: EditorStore
/** The page the user looks at when the message leaves, and another. */
let shown: string
let other: string

beforeEach(() => {
  document = openAgentDocument()
  store = document.store
  shown = store.state.currentPageId
  other = store.graph.addPage('B').id
  offer('create_shape', 'switch_page')
})

afterEach(() => document.close())

/** Turns tools on that Settings may leave off. */
function offer(...tools: string[]): void {
  const on = Object.fromEntries(tools.map((tool) => [tool, true]))
  aiToolOverrides.value = { ...aiToolOverrides.value, ...on }
}

const agents = () => presenceOf(store).agents.value
const theAgent = () => expectDefined(agents()[0], 'the agent')
const layersOn = (pageId: string) => store.graph.getChildren(pageId)

/** A tool the model calls, with its input. */
type Call = [tool: string, input: object]
const drawSquare = (x = 0): Call => [
  'create_shape',
  { type: 'RECTANGLE', x, y: 0, width: 10, height: 10 }
]

/** The chat over a model, or over a named agent's own chat. */
const chatWith = (model: ReturnType<typeof scriptedModel>, lane?: string) =>
  createToolLoopTransport({
    store,
    lane,
    ...playedModel(model)
  })

/**
 * One message from start to end. The model makes a call per step; a function among them is
 * what happens in the document while the model thinks about its next one.
 */
async function reply(script: (Call | (() => unknown))[], lane?: string): Promise<void> {
  const left = [...script]
  const model = scriptedModel(async (step) => {
    for (;;) {
      const next = left.shift()
      if (typeof next !== 'function') return next && [calls(`call-${step}`, ...next)]
      await next()
    }
  })
  await readToEnd(await send(chatWith(model, lane), 'Draw'))
}

test('a reply counts only the edits it made as its own', async () => {
  offer('delete_node')
  const card = store.graph.createNode('RECTANGLE', shown, { name: 'Card' })
  await reply([['delete_node', { id: card.id }]])
  const deletion = expectDefined(store.undo.peekUndo(), 'the deletion')
  expect(runUndoEntries(store)).toEqual([deletion])

  // Nothing to delete: no undo step, and the one on top still belongs to the reply before.
  await reply([['delete_node', { id: 'missing' }]])
  expect(store.undo.peekUndo()).toBe(deletion)
  expect(runUndoEntries(store)).toEqual([])
})

test('a question leaves the screen when the reply that asked it is stopped', async () => {
  offer('ask_user')
  const model = scriptedModel((step) =>
    step === 0 ? [calls('ask', 'ask_user', { questions: [{ question: 'Which one?' }] })] : undefined
  )
  const stop = new AbortController()
  const { signal } = stop
  const reading = readToEnd(await send(chatWith(model), 'Draw', { signal }), signal)
  while (!currentQuestions.value) await Bun.sleep(1)

  stop.abort()
  await reading.catch(() => undefined)
  expect(currentQuestions.value).toBeNull()
})

describe('the page a reply works on', () => {
  test('stays the one it started on while the user looks elsewhere', async () => {
    await reply([() => store.switchPage(other), drawSquare()])

    expect(store.state.currentPageId).toBe(other)
    expect(runPageId(store)).toBe(shown)
    expect([layersOn(shown), layersOn(other)].map(({ length }) => length)).toEqual([1, 0])

    // Undo goes by where the edit was made, not by what is on screen.
    store.undo.undo()
    expect(layersOn(shown)).toEqual([])
    expect(store.state.currentPageId).toBe(other)
  })

  test('changes with switch_page, which takes the user along', async () => {
    await reply([['switch_page', { page: other }], drawSquare()])

    expect(layersOn(other)).toHaveLength(1)
    const places = [runPageId(store), theAgent().pageId, store.state.currentPageId]
    expect(places).toEqual([other, other, other])
  })

  test('is the one on screen once its own is deleted', async () => {
    await reply([])
    expect(runPageId(store)).toBe(shown)
    await store.switchPage(other)
    store.graph.deleteNode(shown)
    expect(runPageId(store)).toBe(other)
  })
})

describe('the agent on the canvas', () => {
  test('stands where its tool worked, and leaves once the reply is over', async () => {
    let whileWorking = agents()
    await reply([drawSquare(), () => (whileWorking = agents())])

    const [{ x, y }] = layersOn(shown)
    const cursor = { x, y, pageId: shown }
    expect(whileWorking).toMatchObject([{ kind: 'chat', status: 'editing', cursor }])
    const [{ name }] = whileWorking
    expect(agents()).toMatchObject([{ name, status: 'idle', cursor: undefined }])
  })

  test.each([
    ['takes the user along when followed', true],
    ['leaves the user where they are otherwise', false]
  ])('goes to the page a script edited, and %s', async (_, followed) => {
    offer('eval')
    appPreferences.value.chat.followAgents = followed
    const card = store.graph.createNode('FRAME', other, { name: 'Card', x: 40, y: 20, width: 80 })
    const title = store.graph.createNode('TEXT', card.id, { name: 'Title', text: 'Hi' })
    const code = [
      `figma.getNodeById('${card.id}').opacity = 0.5`,
      `figma.getNodeById('${title.id}').visible = false`
    ].join('\n')

    let whileWorking = agents()
    let taken = presenceOf(store).followPage
    const look = () => {
      whileWorking = agents()
      taken = presenceOf(store).followPage
    }
    await reply([['eval', { code }], look])

    // The card is outlined, not the title in it as well.
    const cursor = { x: 40, y: 20, pageId: other }
    const place = { pageId: other, cursor, selection: [card.id] }
    expect(whileWorking).toMatchObject([{ status: 'editing', ...place }])
    expect(runPageId(store)).toBe(shown)
    expect(taken).toBe(followed ? other : null)
    if (!followed) expect(store.state.currentPageId).toBe(shown)
  })

  test('goes from the draft it streams to the layer the tool then makes', () => {
    startRun(store, 10)
    const outline = [{ x: 40, y: 60, width: 100, height: 20 }]
    markRunPreview(store, { cursor: { x: 40, y: 60 }, outline })
    const cursor = { x: 40, y: 60, pageId: shown }
    expect(theAgent()).toMatchObject({ status: 'editing', cursor, outline })

    const box = { x: 10, y: 20, width: 30, height: 30 }
    const { id } = store.graph.createNode('RECTANGLE', shown, box)
    markRunWork(store, [id])
    expect(theAgent()).toMatchObject({ selection: [id], outline: undefined })

    endRun(store)
    expect(theAgent()).toMatchObject({ status: 'idle', outline: undefined })
  })
})

describe('a reply the user stops', () => {
  /** Two squares asked for in one step. */
  async function startDrawing({ signal }: AbortController) {
    const model = scriptedModel(() => [
      calls('first', ...drawSquare(0)),
      calls('second', ...drawSquare(40))
    ])
    const stream = await send(chatWith(model), 'Draw', { signal })
    // Breaking off the read is how it ends here.
    return readToEnd(stream, signal).catch(() => undefined)
  }

  test('keeps the edit under way, drops the next, and its agent stays at rest', async () => {
    const underWay = Promise.withResolvers<undefined>()
    const mayGoOn = Promise.withResolvers<undefined>()
    const edit = store.runMutationWithLayout.bind(store)
    spyOn(store, 'runMutationWithLayout').mockImplementation(async (...args) => {
      underWay.resolve(undefined)
      await mayGoOn.promise
      return edit(...args)
    })
    const stop = new AbortController()
    const drawing = startDrawing(stop)
    await underWay.promise
    const run = currentRun(store)

    stop.abort()
    await drawing
    expect(theAgent()).toMatchObject({ status: 'idle', cursor: undefined })
    expect(presenceOf(store).following.value).toBeNull()

    mayGoOn.resolve(undefined)
    await run.settled()
    expect(layersOn(shown)).toHaveLength(1)
    expect(run.undoCalls.map(({ toolCallId }) => toolCallId)).toEqual(['first'])
    expect([...run.changedCalls]).toEqual(['first'])
    const atRest = { status: 'idle', cursor: undefined, selection: undefined }
    expect(theAgent()).toMatchObject(atRest)
  })

  test('before the model answers never started', async () => {
    const stop = new AbortController()
    stop.abort()
    await startDrawing(stop)
    expect(theAgent().status).toBe('idle')
    expect(currentRun(store).active).toBe(false)
  })
})

describe('a named agent', () => {
  test('has a run and a name of its own, until it is dismissed', async () => {
    await reply([drawSquare()])
    await reply([drawSquare()], 'Fern')

    const names = () => agents().map(({ name }) => name)
    expect(names()).toHaveLength(2)
    expect(names()).toContain('Fern')
    const run = currentRun(store, 'Fern')
    expect(run).not.toBe(currentRun(store))
    expect(run.changedCalls.size).toBe(1)

    dropLane(store, 'Fern')
    expect(names()).not.toContain('Fern')
  })

  test('cannot change a frame another agent is building', async () => {
    offer('delete_node')
    const hero = store.graph.createNode('FRAME', shown, { name: 'Hero', width: 400, height: 200 })
    const heading = store.graph.createNode('TEXT', hero.id, { name: 'Heading', text: 'Hi' })
    const builder = addAgent(store, 'chat', undefined, 'Wren')
    builder.update({ status: 'editing' })
    markWorking(store, builder, [hero.id])

    await reply([['delete_node', { id: heading.id }]], 'Fern')

    expect(store.graph.getNode(heading.id)).toBeDefined()
    expect(currentRun(store, 'Fern').changedCalls.size).toBe(0)
  })
})
