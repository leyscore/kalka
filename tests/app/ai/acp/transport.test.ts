import { describe, expect, test } from 'bun:test'

import type { PromptResponse } from '@agentclientprotocol/sdk'
import type { UIMessage, UIMessageChunk } from 'ai'

import { ACP_AGENTS } from '@kalka/core/constants'

import {
  ACPChatTransport,
  earlierConversation,
  imageBlocks,
  promptStream,
  type ACPPromptSession
} from '@/app/ai/acp/transport'

function fakeSession(reply: Promise<PromptResponse>): ACPPromptSession {
  return {
    sessionId: 'session',
    onUpdate: null,
    connection: {
      prompt: () => reply,
      cancel: async () => undefined
    }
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
})

describe('ACPChatTransport', () => {
  test('starts again with the first message when the start ahead of it failed', async () => {
    const transport = new ACPChatTransport({ agentDef: ACP_AGENTS[0] })
    let starts = 0
    Reflect.set(transport, 'startSession', async () => {
      starts += 1
      if (starts === 1) throw new Error('Not ready')
      return { ...fakeSession(Promise.resolve({ stopReason: 'end_turn' })), briefed: false }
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

  test('still briefs the agent when the first message was stopped before it was sent', async () => {
    const prompts: string[] = []
    const transport = new ACPChatTransport({ agentDef: ACP_AGENTS[0] })
    // The process an agent runs in, already up.
    Reflect.set(transport, 'session', {
      sessionId: 'session',
      onUpdate: null,
      readsImages: false,
      briefed: false,
      connection: {
        prompt: async ({ prompt }: { prompt: { text: string }[] }) => {
          prompts.push(prompt[0].text)
          return { stopReason: 'end_turn' }
        },
        cancel: async () => undefined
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
