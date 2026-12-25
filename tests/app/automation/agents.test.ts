import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'

import { SceneGraph, type Vector } from '@kalka/scene-graph'

import { askUserInPanel, currentQuestions, skipQuestions } from '@/app/ai/questions/queue'
import {
  MCP_AGENT_DONE_MS,
  MCP_AGENT_GONE_MS,
  MCP_AGENT_IDLE_MS,
  agentFinished,
  agentStarted,
  endAgentSession,
  finishSessionWork,
  readAgentSession,
  restAgents,
  touchedNodeIds,
  type AgentActivity,
  type AgentSession
} from '@/app/automation/agents'
import type { EditorStore } from '@/app/editor/session'
import { layerActivity, WORKING_RELEASE_MS } from '@/app/presence/activity'
import { finishedWork } from '@/app/presence/finished'
import { presenceOf } from '@/app/presence/registry'

import { documentsPerTest } from '#tests/helpers/editor/stores'

const CLAUDE: AgentSession = { session: 'session-1', kind: 'mcp', client: 'claude-code' }
const PI: AgentSession = { session: 'session-pi', kind: 'harness', client: 'pi' }

const openDocument = documentsPerTest()
let store: EditorStore
let page: string

beforeEach(() => {
  jest.useFakeTimers()
  store = openDocument(new SceneGraph())
  page = store.graph.getPages()[0].id
})

afterEach(() => {
  for (const { session } of [CLAUDE, PI]) endAgentSession(session)
  jest.useRealTimers()
})

const draw = (look: Partial<Vector> = {}, parent = page) =>
  store.graph.createNode('FRAME', parent, { width: 100, height: 80, ...look }).id

const agents = (of = store) => presenceOf(of).agents.value
const agentOf = ({ kind }: AgentSession) => agents().find((agent) => agent.kind === kind)

/** Starts a tool call, and returns how it ends. */
function call(session: AgentSession) {
  const reply = agentStarted(store, session, page)
  return (nodeIds: string[], edited: boolean, activity?: Partial<AgentActivity>) => {
    const done = activity && { read: [], written: [], worked: [], ...activity }
    agentFinished(store, session, { pageId: page, nodeIds, edited, reply, activity: done })
  }
}

/** A call that wrote a layer, which its agent goes on building. */
function build(session: AgentSession): string {
  const layer = draw()
  call(session)([layer], true, { written: [layer], worked: [layer] })
  return layer
}

describe('the session of an MCP client', () => {
  test('is one agent with the name of the client', () => {
    call(CLAUDE)
    call(CLAUDE)
    expect(agents()).toMatchObject([{ kind: 'mcp', model: 'claude-code', status: 'thinking' }])
  })

  test('points at the layers that it reads and edits', () => {
    const card = draw({ x: 40, y: 60 })
    call(CLAUDE)([card], false)
    const cursor = { x: 40, y: 60, pageId: page }
    expect(agents()).toMatchObject([{ status: 'thinking', cursor, selection: [card] }])
    const made = draw()
    call(CLAUDE)([made], true)
    expect(agents()).toMatchObject([{ status: 'editing', selection: [made] }])
  })

  test('goes to the page of those layers', () => {
    const pageId = store.graph.addPage('Other').id
    call(CLAUDE)([draw({}, pageId)], true)
    expect(agents()).toMatchObject([{ pageId, cursor: { pageId } }])
  })

  test('rests when it goes quiet, and leaves if it never says goodbye', () => {
    call(CLAUDE)
    jest.advanceTimersByTime(MCP_AGENT_IDLE_MS)
    expect(agents()).toMatchObject([{ status: 'idle', cursor: undefined }])
    jest.advanceTimersByTime(MCP_AGENT_GONE_MS)
    expect(agents()).toEqual([])
  })

  test('leaves every document when it ends', () => {
    const second = openDocument(new SceneGraph())
    call(CLAUDE)
    agentStarted(second, CLAUDE, second.graph.getPages()[0].id)
    expect([agents(), agents(second)].map(({ length }) => length)).toEqual([1, 1])
    endAgentSession(CLAUDE.session)
    expect([agents(), agents(second)]).toEqual([[], []])
    second.preparationController.dispose()
  })
})

test('a call works on the layers that it names or returns, not on pages', () => {
  const [card, made] = [draw(), draw()]
  const touched = (args: unknown, result: unknown = null) => touchedNodeIds(store, args, result)
  expect(touched({ id: card }, { name: 'Card' })).toEqual([card])
  expect(touched({}, { results: [{ id: made }] })).toEqual([made])
  expect(touched({ ids: [page, store.graph.rootId, card, 'missing'] })).toEqual([card])
})

test('a session is read only when it is complete, of a known kind', () => {
  const acp = { session: 'a', kind: 'acp' }
  for (const session of [acp, PI]) expect(readAgentSession(session)).toMatchObject(session)
  for (const session of [{ ...acp, session: '' }, { ...acp, kind: 'chat' }, undefined])
    expect(readAgentSession(session)).toBeNull()
})

describe('the agent of a chat in the app', () => {
  test('rests as soon as the reply ends, alone', () => {
    call(PI)
    call(CLAUDE)
    restAgents('harness')
    expect([PI, CLAUDE].map((session) => agentOf(session)?.status)).toEqual(['idle', 'thinking'])
  })

  test('takes its open question with it, and leaves those of others', async () => {
    call(PI)
    const asked = askUserInPanel([{ question: 'Which one?' }], 'Pi', PI.session)
    const other = askUserInPanel([{ question: 'Colours?' }], 'Claude', CLAUDE.session)
    restAgents('harness')
    expect(await asked).toBeNull()
    expect(currentQuestions.value?.agent).toBe('Claude')
    skipQuestions()
    expect(await other).toBeNull()
  })

  test('ignores the calls that a reply left running', () => {
    const card = draw()
    const late = call(PI)
    restAgents('harness')
    late([card], true)
    expect(agentOf(PI)?.status).toBe('idle')

    const next = call(PI)
    late([card], true)
    expect(agentOf(PI)?.status).toBe('thinking')
    next([card], true)
    expect(agentOf(PI)?.status).toBe('editing')
  })
})

describe('the layers that an agent builds', () => {
  test('are marked until it is done with them', () => {
    const card = build(CLAUDE)
    expect(agentOf(CLAUDE)?.working).toEqual([card])
    expect(layerActivity(store, card)?.write?.kind).toBe('mcp')
    expect(finishSessionWork(store, CLAUDE, null)).toEqual([card])
    expect(agentOf(CLAUDE)?.working).toBeUndefined()
  })

  test('are not those it only reads', () => {
    const card = draw()
    call(CLAUDE)([card], false, { read: [card] })
    expect(layerActivity(store, card)?.read?.kind).toBe('mcp')
    expect(agentOf(CLAUDE)?.working).toBeUndefined()
  })

  test('are let go when the reply of its chat ends, or its session', () => {
    build(PI)
    build(CLAUDE)
    restAgents('harness')
    expect([PI, CLAUDE].map((session) => agentOf(session)?.working?.length)).toEqual([undefined, 1])
    endAgentSession(CLAUDE.session)
    expect(agentOf(CLAUDE)).toBeUndefined()
  })

  test('stay marked while it rests, but not for ever', () => {
    const card = build(CLAUDE)
    jest.advanceTimersByTime(MCP_AGENT_IDLE_MS)
    expect(agentOf(CLAUDE)?.working).toEqual([card])
    jest.advanceTimersByTime(WORKING_RELEASE_MS - MCP_AGENT_IDLE_MS)
    expect(agentOf(CLAUDE)?.working).toBeUndefined()
  })
})

describe('the work of an agent', () => {
  const finished = () => finishedWork(store).value.flatMap(({ nodeIds }) => nodeIds)

  test('is not finished because an MCP client thinks for a while', () => {
    const card = build(CLAUDE)
    jest.advanceTimersByTime(2 * 60_000)
    expect(finished()).toEqual([])
    const second = build(CLAUDE)
    jest.advanceTimersByTime(MCP_AGENT_DONE_MS)
    expect(finished()).toEqual([card, second])
  })

  test('is finished soon after an MCP client says so, unless it edits again', () => {
    const card = build(CLAUDE)
    finishSessionWork(store, CLAUDE, null)
    call(CLAUDE)([card], false, { read: [card] })
    expect(finished()).toEqual([])
    jest.advanceTimersByTime(MCP_AGENT_IDLE_MS)
    expect(finished()).toEqual([card])

    build(CLAUDE)
    expect(finished()).toEqual([])
    jest.advanceTimersByTime(MCP_AGENT_IDLE_MS)
    expect(finished()).toEqual([])
  })

  test('is finished when its session ends', () => {
    const card = build(CLAUDE)
    endAgentSession(CLAUDE.session)
    expect(finished()).toEqual([card])
  })

  test('is finished when the reply of its chat ends, however long it was quiet', () => {
    const card = build(PI)
    jest.advanceTimersByTime(MCP_AGENT_DONE_MS)
    expect(agentOf(PI)?.status).toBe('editing')
    expect(finished()).toEqual([])
    restAgents('harness')
    expect(finished()).toEqual([card])
  })
})
