import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test } from 'bun:test'

import { readUIMessageStream, type UIMessage } from 'ai'

import { createToolLoopTransport } from '@/app/ai/chat/tool-loop'
import { matchesRecordedStep, rebuildStepMessages } from '@/app/ai/chat/trace/rebuild'
import { createRunRecorder } from '@/app/ai/chat/trace/recorder'
import type { RunTrace } from '@/app/ai/chat/trace/types'
import { createAITools } from '@/app/ai/tools'
import { aiToolOverrides } from '@/app/ai/tools/preferences'

import { expectDefined } from '#tests/helpers/assert'
import { openAgentDocument, type AgentDocument } from '#tests/helpers/chat/agent-document'
import { calls, says, scriptedModel, send } from '#tests/helpers/chat/scripted-model'
import { memoryTraceStore } from '#tests/helpers/chat/trace-store'

let document: AgentDocument
beforeEach(() => {
  document = openAgentDocument()
  aiToolOverrides.value = { create_shape: true }
})
afterEach(() => document.close())

const said = (role: 'user' | 'assistant', id: string, text: string): UIMessage => ({
  id,
  role,
  parts: [{ type: 'text', text }]
})

const drawAt = (x: number) =>
  calls(`draw at ${x}`, 'create_shape', { type: 'RECTANGLE', x, y: 0, width: 10, height: 10 })

/** A chat already under way in which the model draws, thinks and draws again, then concludes. */
async function recordConversation() {
  const answers = [
    [drawAt(0)],
    [...says('One more beside it.', 'reasoning'), drawAt(20)],
    says('Drew two rectangles.')
  ]
  const { store, runs, assets } = memoryTraceStore()
  const recorder = createRunRecorder(store)
  const transport = createToolLoopTransport({
    store: document.store,
    model: scriptedModel((request) => answers[request]),
    providerID: 'openai',
    effectiveModelID: 'test',
    maxOutputTokens: 100,
    thinkingLevel: () => 'default',
    diagnosticContext: { sessionId: 'conversation', runId: 'run' },
    recorder
  })
  const asked = [
    said('user', 'greeting', 'Hello'),
    said('assistant', 'answer', 'Hi'),
    said('user', 'request', 'Draw two rectangles')
  ]
  let reply: UIMessage | undefined
  for await (const latest of readUIMessageStream({ stream: await send(transport, asked) })) {
    reply = latest
  }
  await recorder.flush()
  const run: RunTrace = expectDefined(runs.get('run'), 'the recorded run')
  return { run, assets, conversation: [...asked, expectDefined(reply, 'the reply')] }
}

test('a run records how it went, and what it told the model once', async () => {
  const { run, assets } = await recordConversation()

  expect(run).toMatchObject({
    outcome: 'completed',
    input: { through: 'request', messages: 3 }
  })
  const steps = run.steps.map(({ request, response }) => [request.messages, response.finishReason])
  // Each step sends what the one before added: the call, and its result.
  expect(steps).toEqual([
    [3, 'tool-calls'],
    [5, 'tool-calls'],
    [7, 'stop']
  ])
  expect(assets.get(run.instructions)?.kind).toBe('instructions')
  expect(assets.get(expectDefined(run.tools, 'the tools it had'))).toMatchObject({
    kind: 'tools',
    tools: expect.arrayContaining([expect.objectContaining({ name: 'create_shape' })])
  })
})

test('every step rebuilds from the conversation, as long as nothing in it changed', async () => {
  const { run, conversation } = await recordConversation()
  const tools = createAITools(document.store)
  const rebuilds = (messages: UIMessage[]) =>
    Promise.all(run.steps.map(({ index }) => matchesRecordedStep(messages, run, index, tools)))

  expect(await rebuilds(conversation)).toEqual([true, true, true])
  const reworded = conversation.with(2, said('user', 'request', 'Draw three rectangles'))
  expect(await rebuilds(reworded)).toEqual([false, false, false])

  const last = await rebuildStepMessages(conversation, run, 2, tools)
  expect(last.filter(({ role }) => role === 'tool')).toHaveLength(2)
})
