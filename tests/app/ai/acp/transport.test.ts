import { describe, expect, test } from 'bun:test'

import type { PromptResponse } from '@agentclientprotocol/sdk'
import type { UIMessage, UIMessageChunk } from 'ai'

import { ACP_AGENTS } from '@kalka/core/constants'

import type { AgentSettings } from '@/app/ai/acp/settings'
import {
  ACPChatTransport,
  earlierConversation,
  imageBlocks,
  promptStream,
  type ACPPromptSession,
  type ACPReplyUsage
} from '@/app/ai/acp/transport'
import { createDeferred } from '@/app/runtime/deferred'

const running = createDeferred<undefined>().promise

function fakeSession(
  reply: Promise<PromptResponse>,
  closed: Promise<void> = running
): ACPPromptSession {
  return {
    sessionId: 'session',
    onUpdate: null,
    connection: {
      prompt: () => reply,
      cancel: async () => undefined,
      closed
    }
  }
}

/** A session whose agent said something, then leaves its prompt unanswered. */
function unansweredSession() {
  const exit = createDeferred<undefined>()
  const session = fakeSession(createDeferred<PromptResponse>().promise, exit.promise)
  return {
    session,
    say: (text: string) =>
      session.onUpdate?.({
        sessionId: 'session',
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }
      }),
    exit: () => exit.resolve(undefined)
  }
}

async function readAll(stream: ReadableStream<UIMessageChunk>): Promise<UIMessageChunk[]> {
  const chunks: UIMessageChunk[] = []
  for await (const chunk of stream) chunks.push(chunk)
  return chunks
}

describe('promptStream', () => {
  test('ends when the agent ends its turn, so the chat takes the next message', async () => {
    const session = fakeSession(Promise.resolve({ stopReason: 'end_turn' }))
    const chunks = await readAll(promptStream(session, 'test', undefined, String))
    expect(chunks.at(-1)).toEqual({ type: 'finish', finishReason: 'stop' })
    expect(session.onUpdate).toBeNull()
  })

  test('counts what each reply used, and only what it added to the cost of the session', async () => {
    const counted: ACPReplyUsage[] = []
    const session: ACPPromptSession = {
      ...fakeSession(
        Promise.resolve({
          stopReason: 'end_turn',
          usage: { totalTokens: 120, inputTokens: 20, outputTokens: 20, cachedReadTokens: 80 }
        })
      ),
      onUsage: (used) => counted.push(used)
    }
    for (const amount of [0.5, 0.75]) {
      const reading = readAll(promptStream(session, 'test', undefined, String))
      session.onUpdate?.({
        sessionId: 'session',
        update: {
          sessionUpdate: 'usage_update',
          used: 100,
          size: 200_000,
          cost: { amount, currency: 'USD' }
        }
      })
      await reading
    }
    expect(counted).toEqual([
      { replies: 1, cost: 0.5, input: 100, output: 20, cacheRead: 80, cacheWrite: 0 },
      { replies: 1, cost: 0.25, input: 100, output: 20, cacheRead: 80, cacheWrite: 0 }
    ])
  })

  test('ends with the agent error when the prompt fails', async () => {
    const session = fakeSession(Promise.reject(new Error('Credit balance is too low')))
    const chunks = await readAll(promptStream(session, 'test', undefined, () => 'No credit'))
    expect(chunks).toContainEqual({ type: 'error', errorText: 'No credit' })
    expect(chunks.at(-1)).toEqual({ type: 'finish', finishReason: 'error' })
  })

  test('draws the HTML of a reply on the canvas and shows only its words', async () => {
    const turn = Promise.withResolvers<PromptResponse>()
    const session = fakeSession(turn.promise)
    const drawn: string[] = []
    const stream = promptStream(session, 'test', undefined, String, {
      start: () => undefined,
      delta: (_id, text) => void drawn.push(text),
      finish: () => void drawn.push('finished')
    })
    const text = 'Here.\n```kalka-html name=hero\n<h1>Signal</h1>\n```\nDone.'
    session.onUpdate?.({
      sessionId: 'session',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }
    })
    turn.resolve({ stopReason: 'end_turn' })
    const words = (await readAll(stream)).flatMap((chunk) =>
      chunk.type === 'text-delta' ? [chunk.delta] : []
    )
    expect(words.join('')).toContain('Done.')
    expect(words.join('')).not.toContain('Signal')
    expect(drawn.join('')).toContain('<h1>Signal</h1>')
    expect(drawn.at(-1)).toBe('finished')
  })

  test('ends with a failure when the agent exits, keeping what it wrote', async () => {
    const { session, say, exit } = unansweredSession()
    session.reply = new AbortController()
    const reading = readAll(promptStream(session, 'test', undefined, String))
    say('Half a page')
    exit()
    const chunks = await reading
    expect(chunks).toContainEqual(expect.objectContaining({ delta: 'Half a page' }))
    expect(chunks.find(({ type }) => type === 'error')).toEqual({
      type: 'error',
      errorText: 'AgentExitedError: Agent process exited unexpectedly.'
    })
    expect(chunks.at(-1)).toEqual({ type: 'finish', finishReason: 'error' })
    expect(session.reply.signal.aborted).toBe(true)
  })

  test('takes the answer of an agent that exits right after it', async () => {
    const answer = createDeferred<PromptResponse>()
    const exit = createDeferred<undefined>()
    const reading = readAll(
      promptStream(fakeSession(answer.promise, exit.promise), 'test', undefined, String)
    )
    exit.resolve(undefined)
    answer.resolve({ stopReason: 'end_turn' })
    expect((await reading).at(-1)).toEqual({ type: 'finish', finishReason: 'stop' })
  })

  test('ends without a failure when the app stops the agent', async () => {
    const { session, exit } = unansweredSession()
    const reading = readAll(promptStream(session, 'test', undefined, String))
    session.stopping = true
    exit()
    const chunks = await reading
    expect(chunks.some(({ type }) => type === 'error')).toBe(false)
    expect(chunks.at(-1)).toEqual({ type: 'finish', finishReason: 'stop' })
  })
})

/** The settings of an agent that is where the person wants it. */
const settled: AgentSettings = { update: () => undefined, apply: async () => undefined }

describe('ACPChatTransport', () => {
  test('starts again with the first message when the start ahead of it failed', async () => {
    const transport = new ACPChatTransport({ agentDef: ACP_AGENTS[0] })
    let starts = 0
    Reflect.set(transport, 'startSession', async () => {
      starts += 1
      if (starts === 1) throw new Error('Not ready')
      return {
        ...fakeSession(Promise.resolve({ stopReason: 'end_turn' })),
        settings: settled,
        briefed: false
      }
    })
    transport.warm()
    transport.warm()
    const chunks = await readAll(
      await transport.sendMessages({
        trigger: 'submit-message',
        chatId: 'chat',
        messageId: undefined,
        messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] }],
        abortSignal: undefined
      })
    )
    expect(starts).toBe(2)
    expect(chunks.at(-1)).toMatchObject({ type: 'finish', finishReason: 'stop' })
  })

  /** Sends a first message to an agent that is still starting. */
  function sendWhileStarting() {
    const transport = new ACPChatTransport({ agentDef: ACP_AGENTS[0] })
    const started = createDeferred<
      ACPPromptSession & { briefed: boolean; settings: AgentSettings }
    >()
    let starts = 0
    Reflect.set(transport, 'startSession', () => {
      starts += 1
      return started.promise
    })
    const send = (abortSignal?: AbortSignal) =>
      transport.sendMessages({
        trigger: 'submit-message',
        chatId: 'chat',
        messageId: undefined,
        messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] }],
        abortSignal
      })
    return { transport, started, send, starts: () => starts }
  }

  test('Stop ends a message at once while the agent starts, which the next one takes', async () => {
    const { started, send, starts } = sendWhileStarting()
    const stop = new AbortController()
    const stopped = send(stop.signal)
    stop.abort()
    await expect(stopped).rejects.toThrow('aborted')
    const next = send()
    started.resolve({
      ...fakeSession(Promise.resolve({ stopReason: 'end_turn' })),
      settings: settled,
      briefed: false
    })
    expect((await readAll(await next)).at(-1)).toMatchObject({ finishReason: 'stop' })
    expect(starts()).toBe(1)
  })

  test('leaves an agent that is still starting without waiting for it', async () => {
    const { transport } = sendWhileStarting()
    let kills = 0
    Reflect.set(transport, 'child', { kill: async () => void (kills += 1) })
    transport.warm()
    await transport.destroy()
    expect(kills).toBe(1)
  })

  test('changes the model before the message, and at once between two messages', async () => {
    const said: string[] = []
    const answer = createDeferred<PromptResponse>()
    const transport = new ACPChatTransport({ agentDef: ACP_AGENTS[0] })
    const session = fakeSession(answer.promise)
    const prompt = session.connection.prompt
    session.connection.prompt = (request) => {
      said.push('message')
      return prompt(request)
    }
    const settings = { ...settled, apply: async () => void said.push('settings') }
    Reflect.set(transport, 'session', { ...session, settings, readsImages: false, briefed: true })
    transport.choiceChanged()
    const reply = await transport.sendMessages({
      trigger: 'submit-message',
      chatId: 'chat',
      messageId: undefined,
      messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] }],
      abortSignal: undefined
    })
    // A reply keeps the model it started with.
    transport.choiceChanged()
    expect(said).toEqual(['settings', 'settings', 'message'])
    answer.resolve({ stopReason: 'end_turn' })
    await readAll(reply)
    transport.choiceChanged()
    expect(said).toHaveLength(4)
  })

  test('still briefs the agent when the first message was stopped before it was sent', async () => {
    const prompts: string[] = []
    const transport = new ACPChatTransport({ agentDef: ACP_AGENTS[0] })
    // The process an agent runs in, already up.
    Reflect.set(transport, 'session', {
      sessionId: 'session',
      onUpdate: null,
      readsImages: false,
      settings: settled,
      briefed: false,
      connection: {
        prompt: async ({ prompt }: { prompt: { text: string }[] }) => {
          prompts.push(prompt[0].text)
          return { stopReason: 'end_turn' }
        },
        cancel: async () => undefined,
        closed: running
      }
    })
    const send = async (text: string, abortSignal?: AbortSignal) =>
      readAll(
        await transport.sendMessages({
          trigger: 'submit-message',
          chatId: 'chat',
          messageId: undefined,
          messages: [{ id: text, role: 'user', parts: [{ type: 'text', text }] }],
          abortSignal
        })
      )

    await send('Stopped', AbortSignal.abort())
    await send('First')
    await send('Second')

    expect(prompts).toHaveLength(2)
    expect(prompts[0]).toContain('design assistant inside Kalka')
    expect(prompts[0]).toEndWith('First')
    expect(prompts[1]).toBe('Second')
  })
})

describe('earlierConversation', () => {
  const message = (id: string, role: 'user' | 'assistant', text: string): UIMessage => ({
    id,
    role,
    parts: [{ type: 'text', text }]
  })

  test('gives a new session the conversation before the message it answers', () => {
    const transcript = earlierConversation([
      message('1', 'user', 'Design a landing page'),
      message('2', 'assistant', 'Hero and header are in.'),
      message('3', 'user', 'Now the footer')
    ])
    expect(transcript).toContain('Design a landing page')
    expect(transcript).toContain('Hero and header are in.')
    expect(transcript).not.toContain('Now the footer')
  })

  test('is null for a first message, and keeps the end of a long conversation', () => {
    expect(earlierConversation([message('1', 'user', 'Hello')])).toBeNull()
    const long = earlierConversation([
      message('1', 'user', `start ${'x'.repeat(40_000)}`),
      message('2', 'assistant', 'latest state'),
      message('3', 'user', 'go on')
    ])
    expect(long).toContain('latest state')
    expect(long).not.toContain('start ')
  })
})

describe('imageBlocks', () => {
  test("turns a message's attached images into prompt images", () => {
    const blocks = imageBlocks({
      id: '1',
      role: 'user',
      parts: [
        { type: 'text', text: 'Make it look like this' },
        { type: 'file', mediaType: 'image/png', url: 'data:image/png;base64,iVBORw0KGgo=' },
        { type: 'file', mediaType: 'application/pdf', url: 'data:application/pdf;base64,JVBERg==' }
      ]
    })
    expect(blocks).toEqual([{ type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' }])
  })

  test('is empty without a message or images', () => {
    expect(imageBlocks(undefined)).toEqual([])
    expect(imageBlocks({ id: '1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] })).toEqual(
      []
    )
  })
})
