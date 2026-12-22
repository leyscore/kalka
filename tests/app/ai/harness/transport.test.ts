import { afterEach, beforeEach, expect, test } from 'bun:test'

import type { UIMessageChunk } from 'ai'

import type { HarnessSidecarMessage } from '@kalka/harness'

import type { HarnessProcess } from '@/app/ai/harness/process'
import { HarnessChatTransport } from '@/app/ai/harness/transport'

import { expectDefined } from '#tests/helpers/assert'

interface Request {
  id: string
  method: string
}

/**
 * A companion that answers session requests at once and holds each turn open, so the test
 * decides when its events and its answer arrive, as Pi's do after a Stop.
 */
class FakeCompanion {
  output?: ReadableStreamDefaultController<HarnessSidecarMessage>
  starts = 0
  kills = 0
  readonly asked: Request[] = []
  /** Requests that get this error for an answer, by method. */
  readonly refusals: Record<string, string> = {}
  /** The pipe to the companion is broken for turns. */
  broken = false
  /** What it still has to answer, while Pi is starting. */
  private readonly unanswered: string[] = []
  slow = false

  spawn = async (): Promise<HarnessProcess> => {
    this.starts++
    return {
      child: {
        write: async () => undefined,
        kill: async () => {
          this.kills++
          this.exit()
        }
      },
      messages: new ReadableStream({ start: (output) => void (this.output = output) }),
      send: async (request) => this.receive(request as Request)
    }
  }

  exit = () => {
    this.output?.close()
    this.output = undefined
  }

  private receive({ id, method }: Request): void {
    this.asked.push({ id, method })
    if (this.slow) this.unanswered.push(id)
    else if (method !== 'session.turn') this.answer(id, this.refusals[method])
    else if (this.broken) throw new Error('Pipe closed')
  }

  /** Pi is up: what waited for it gets its answer. */
  ready(): void {
    this.slow = false
    for (const id of this.unanswered.splice(0)) this.answer(id)
  }

  /** How many times it was asked for something. */
  count = (method: string) => this.asked.filter((request) => request.method === method).length

  /** The latest turn, to give events and its final answer to. */
  turn() {
    const { id } = expectDefined(
      this.asked.findLast(({ method }) => method === 'session.turn'),
      'turn'
    )
    return {
      say: (text: string) =>
        this.output?.enqueue({ type: 'turn.event', id, event: { type: 'text-delta', text } }),
      end: () => this.answer(id)
    }
  }

  private answer(id: string, error?: string): void {
    this.output?.enqueue({ type: 'response', id, ...(error ? { error } : { result: {} }) })
  }
}

let companion: FakeCompanion
let transport: HarnessChatTransport
beforeEach(() => {
  companion = new FakeCompanion()
  transport = new HarnessChatTransport({
    sessionId: 'session',
    environment: {},
    spawnProcess: companion.spawn,
    configuration: {
      adapter: 'pi',
      sandbox: 'just-bash',
      model: 'test',
      settings: {},
      instructions: '',
      mcpServers: {}
    }
  })
})
afterEach(() => transport.destroy())

/** Sends a message, and gives the reply to read once the companion has the turn. */
async function send(abortSignal?: AbortSignal) {
  const reply = await transport.sendMessages({
    chatId: 'chat',
    messages: [{ id: crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text: 'Hi' }] }],
    trigger: 'submit-message',
    messageId: undefined,
    abortSignal
  })
  await Promise.resolve()
  return reply
}

async function read(reply: ReadableStream<UIMessageChunk>) {
  const chunks = await Array.fromAsync(reply)
  return {
    last: chunks.at(-1),
    text: chunks.map((chunk) => (chunk.type === 'text-delta' ? chunk.delta : '')).join('')
  }
}

async function pong(abortSignal?: AbortSignal): Promise<void> {
  const reply = await send(abortSignal)
  const turn = companion.turn()
  turn.say('pong')
  turn.end()
  expect(await read(reply)).toMatchObject({ text: 'pong', last: { type: 'finish' } })
}

test('a stopped turn keeps the session, and what still comes of it is ignored', async () => {
  const stop = new AbortController()
  const reply = await send(stop.signal)
  const stopped = companion.turn()
  stopped.say('one')
  // As the AI SDK's Chat.stop does: abort the request, then drop the reader.
  stop.abort()
  await reply.cancel()
  stopped.say('two')
  stopped.end()

  await pong()
  expect(companion.starts).toBe(1)
  expect(companion.count('session.create')).toBe(1)
  expect(companion.count('session.cancel')).toBe(1)
})

test('a turn that is over is not stopped, which would hit the next one', async () => {
  const late = new AbortController()
  await pong(late.signal)
  const reply = await send()
  late.abort()
  const turn = companion.turn()
  turn.say('still here')
  turn.end()
  expect((await read(reply)).text).toBe('still here')
  expect(companion.count('session.cancel')).toBe(0)
})

test('a message stopped before it went out does not go', async () => {
  await expect(send(AbortSignal.abort())).rejects.toThrow('aborted')
  expect(companion.count('session.turn')).toBe(0)
})

test('a turn that cannot reach the companion ends with an error', async () => {
  companion.broken = true
  expect((await read(await send())).last).toEqual({ type: 'error', errorText: 'Pipe closed' })
  companion.broken = false
  await pong()
  expect(companion.starts).toBe(2)
})

test('a companion that exits fails its turn, and the next message starts another', async () => {
  const reply = await send()
  companion.turn().say('Half a page')
  companion.exit()
  expect(await read(reply)).toEqual({
    text: 'Half a page',
    last: { type: 'error', errorText: 'Agent process exited unexpectedly.' }
  })
  await pong()
  expect(companion.starts).toBe(2)
  expect(companion.count('session.create')).toBe(2)
})

test('Stop while Pi starts ends the message at once, and the next one takes the same Pi', async () => {
  companion.slow = true
  const stop = new AbortController()
  const stopped = send(stop.signal)
  await Bun.sleep(0)
  stop.abort()
  await expect(stopped).rejects.toThrow('aborted')
  const next = pong()
  await Bun.sleep(0)
  companion.ready()
  await next
  expect(companion.starts).toBe(1)
  expect(companion.count('session.create')).toBe(1)
})

test('ending the chat in the middle of a turn ends the reply, without an error', async () => {
  const reply = await send()
  await transport.destroy()
  expect((await read(reply)).last).toMatchObject({ type: 'finish', finishReason: 'stop' })
  expect(companion.count('session.destroy')).toBe(1)
  expect(companion.kills).toBe(1)
})

test('a session that could not be kept stops its process, and is not deleted', async () => {
  companion.refusals['session.stop'] = 'Resume storage failed'
  await pong()
  await expect(transport.stop()).rejects.toThrow('Resume storage failed')
  await transport.stop()
  expect(companion.kills).toBe(1)
  expect(companion.count('session.stop')).toBe(1)
  expect(companion.count('session.destroy')).toBe(0)
})
