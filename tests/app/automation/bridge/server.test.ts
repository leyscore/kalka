import { afterEach, beforeEach, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { agentStarted, endAgentSession, type AgentSession } from '@/app/automation/agents'
import { connectAutomation } from '@/app/automation/bridge/server'
import type { EditorStore } from '@/app/editor/session'
import { presenceOf } from '@/app/presence/registry'

import { expectDefined } from '#tests/helpers/assert'
import { asDouble } from '#tests/helpers/doubles'
import { documentsPerTest } from '#tests/helpers/editor/stores'

const CLAUDE: AgentSession = { session: 'bridge-session', kind: 'mcp', client: 'claude-code' }

/** The app's end of a connection to the MCP server. As in a browser, it closes later than asked. */
class FakeSocket {
  static readonly OPEN = 1
  static last?: FakeSocket
  readyState = 1
  onmessage?: (event: { data: string }) => Promise<void>
  onclose?: (event: { code: number; reason: string }) => void

  constructor() {
    FakeSocket.last = this
  }

  send() {
    // The tests read what the app shows, not what it answers.
  }

  close() {
    this.readyState = 2
  }

  hasClosed() {
    this.readyState = 3
    this.onclose?.({ code: 1000, reason: '' })
  }
}

const { WebSocket } = globalThis
const openDocument = documentsPerTest()
let store: EditorStore

beforeEach(() => {
  globalThis.WebSocket = asDouble<typeof WebSocket>(FakeSocket)
  store = openDocument(new SceneGraph())
  agentStarted(store, CLAUDE, store.graph.getPages()[0].id)
})

afterEach(() => {
  endAgentSession(CLAUDE.session)
  globalThis.WebSocket = WebSocket
})

const agentCount = () => presenceOf(store).agents.value.length

function connect() {
  const { disconnect } = connectAutomation(() => store, 'token', 'ws://automation.test')
  const socket = expectDefined(FakeSocket.last, 'socket')
  return {
    disconnect,
    hasClosed: () => socket.hasClosed(),
    /** A call of the agent's session comes through. */
    call: async () => {
      const request = { type: 'request', id: '1', command: 'unknown', args: { agent: CLAUDE } }
      await socket.onmessage?.({ data: JSON.stringify(request) })
    }
  }
}

test('an agent stays when its session comes back over the next connection', async () => {
  const old = connect()
  await old.call()
  old.disconnect()
  const next = connect()
  await next.call()
  old.hasClosed()
  expect(agentCount()).toBe(1)

  next.disconnect()
  next.hasClosed()
  expect(agentCount()).toBe(0)
})

test('an agent leaves with the only connection that carried its session', async () => {
  const old = connect()
  await old.call()
  old.disconnect()
  connect()
  expect(agentCount()).toBe(1)
  old.hasClosed()
  expect(agentCount()).toBe(0)
})
