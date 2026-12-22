import { afterEach, beforeEach, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { createRunPreview } from '@/app/ai/preview/run'
import { runAgentId, runPageId, startRun } from '@/app/ai/tools/run'
import { createEditorStore } from '@/app/editor/session'
import { onAgentPreview, type AgentPreviewEvent } from '@/app/presence/preview-stream'

import { expectDefined } from '#tests/helpers/assert'

const CALL = 'call-1'

let store: ReturnType<typeof createEditorStore>
let preview: ReturnType<typeof createRunPreview>
/** What the other people in the room hear. */
let heard: AgentPreviewEvent[]

beforeEach(() => {
  store = createEditorStore(new SceneGraph())
  preview = createRunPreview(store)
  heard = []
  onAgentPreview(store, (event) => heard.push(event))
})
afterEach(() => store.preparationController.dispose())

function startAgent(): string {
  startRun(store, 10)
  return expectDefined(runAgentId(store), 'agent')
}

test('the room hears of an agent’s drawing, step by step', () => {
  const agentId = startAgent()
  preview.start(CALL)
  preview.delta(CALL, '{"jsx":"<Frame')
  preview.finish(CALL)
  preview.clear()
  expect(heard).toEqual([
    { type: 'start', agentId, callId: CALL, pageId: runPageId(store) },
    { type: 'delta', agentId, callId: CALL, text: '{"jsx":"<Frame' },
    { type: 'finish', agentId, callId: CALL },
    { type: 'clear', agentId }
  ])
})

test('the room hears once that a call is over, stopped or finished', () => {
  startAgent()
  const request = new AbortController()
  preview.start('finished', request.signal)
  preview.start('stopped', request.signal)
  preview.finish('finished')
  request.abort()
  const over = heard.flatMap((event) => (event.type === 'finish' ? [event.callId] : []))
  expect(over).toEqual(['finished', 'stopped'])
})

test('the room hears nothing before there is an agent to show', () => {
  preview.start(CALL)
  preview.delta(CALL, '<Frame')
  preview.clear()
  expect(heard).toEqual([])
})

test('the room never hears of HTML', () => {
  startAgent()
  preview.html.start(CALL)
  preview.html.delta(CALL, '{"html":"<div>Local only')
  preview.html.finish(CALL)
  expect(heard).toEqual([])
})
