import { afterEach, describe, expect, test } from 'bun:test'

import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'

import { SceneGraph } from '@kalka/scene-graph'

import {
  createRemotePreviewRouter,
  decodeAgentPreview,
  encodeAgentPreview,
  encodeAgentPreviewMessages,
  MAX_PREVIEW_DELTA_LENGTH,
  shareAgentPreviews,
  type RemotePreviewController
} from '@/app/collab/agent-preview'
import { connectCollabRoom } from '@/app/collab/room/connection'
import { createEditorStore } from '@/app/editor/session'
import { publishAgentPreview, type AgentPreviewEvent } from '@/app/presence/preview-stream'

import { createMemoryRooms } from '#tests/helpers/collab/memory-transport'

const call = { agentId: 'fern', callId: 'one' }
const start = { type: 'start', ...call, pageId: '0:1' } as const
const said = (text: string) => ({ type: 'delta', ...call, text }) as const
const finish = { type: 'finish', ...call } as const
const clear = { type: 'clear', agentId: 'fern' } as const

describe('a message', () => {
  test.each<AgentPreviewEvent>([start, said('{"jsx":"<Frame'), finish, clear])(
    'arrives as it was sent: %p',
    (event) => {
      expect(encodeAgentPreviewMessages(event).map(decodeAgentPreview)).toEqual([event])
      expect(decodeAgentPreview(encodeAgentPreview(event))).toEqual(event)
    }
  )

  test.each([
    'not json',
    JSON.stringify({ type: 'start', ...call }),
    JSON.stringify({ type: 'run', ...call }),
    JSON.stringify({ ...clear, agentId: '' }),
    JSON.stringify({ ...clear, agentId: 'x'.repeat(65) }),
    JSON.stringify(said('x'.repeat(MAX_PREVIEW_DELTA_LENGTH + 1)))
  ])('of a broken or hostile app is not read: %.60s', (text) => {
    expect(decodeAgentPreview(new TextEncoder().encode(text))).toBeNull()
  })

  test('too long for one goes in several, cut anywhere, even through an emoji', () => {
    const long = MAX_PREVIEW_DELTA_LENGTH
    const text = `${'x'.repeat(long - 1)}🙂${'y'.repeat(long)}`
    const parts = encodeAgentPreviewMessages(said(text)).map((message) => {
      const event = decodeAgentPreview(message)
      return event?.type === 'delta' ? event.text : expect.unreachable()
    })
    expect(parts.map(({ length }) => length)).toEqual([long, long, 1])
    expect(parts.join('')).toBe(text)
  })
})

/** Something to draw previews on, and what it was asked to draw, with each call numbered. */
function canvas() {
  const drawn: string[] = []
  const calls: string[] = []
  const numberOf = (id: string) => {
    if (!calls.includes(id)) calls.push(id)
    return calls.indexOf(id) + 1
  }
  const controller: RemotePreviewController = {
    start: (id) => void drawn.push(`start ${numberOf(id)}`),
    delta: (id, text) => void drawn.push(`${numberOf(id)}: ${text}`),
    finish: (id) => void drawn.push(`finish ${numberOf(id)}`),
    clear: () => void drawn.push('clear')
  }
  return { drawn, controller }
}

describe('what agents of others draw', () => {
  test('is kept apart, though their agents and calls have the same IDs', () => {
    const { drawn, controller } = canvas()
    const { receive } = createRemotePreviewRouter(
      controller,
      (pageId) => void drawn.push(`page ${pageId}`)
    )
    receive(start, 'Ana')
    receive({ ...start, pageId: '0:2' }, 'Bo')
    receive(said('<Frame'), 'Bo')
    receive(finish, 'Ana')
    receive(said('/>'), 'Bo')
    expect(drawn).toEqual([
      'page 0:1',
      'start 1',
      'page 0:2',
      'start 2',
      '2: <Frame',
      'finish 1',
      '2: />'
    ])
  })

  test('is left out when its start was missed, and ends with its agent or its owner', () => {
    const { drawn, controller } = canvas()
    const { receive, peerLeft } = createRemotePreviewRouter(controller, () => undefined)
    receive(said('missed'), 'Ana')
    receive(start, 'Ana')
    receive({ ...start, agentId: 'orbit' }, 'Ana')
    receive(clear, 'Ana')
    expect(drawn).toEqual(['start 1', 'start 2', 'finish 1'])
    peerLeft('Bo')
    peerLeft('Ana')
    peerLeft('Ana')
    expect(drawn.slice(3)).toEqual(['finish 2'])
  })
})

describe('in a room', () => {
  const cleanUp: (() => void)[] = []
  afterEach(() => {
    for (const undo of cleanUp.splice(0)) undo()
  })

  test('what an agent draws shows to the others until its owner leaves', async () => {
    const rooms = createMemoryRooms()
    const enter = () => {
      const ydoc = new Y.Doc()
      const room = connectCollabRoom({
        roomId: 'c'.repeat(32),
        ydoc,
        awareness: new Awareness(ydoc),
        joinRoom: rooms.join,
        updatePeersList: () => undefined
      })
      const store = createEditorStore(new SceneGraph())
      const { drawn, controller } = canvas()
      cleanUp.push(
        shareAgentPreviews(store, room, () => controller),
        () => store.preparationController.dispose(),
        () => ydoc.destroy()
      )
      return { store, drawn, leave: () => room.room.leave() }
    }
    const [host, guest] = [enter(), enter()]
    await rooms.settle()
    for (const event of [start, said('<Frame')]) publishAgentPreview(host.store, event)
    await rooms.settle()
    expect(guest.drawn).toEqual(['start 1', '1: <Frame'])
    await host.leave()
    await rooms.settle()
    expect(guest.drawn.slice(2)).toEqual(['finish 1'])
    // Its owner has a preview of its own, which this one would double.
    expect(host.drawn).toEqual([])
  })
})
