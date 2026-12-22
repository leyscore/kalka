import { expect, spyOn, test } from 'bun:test'
import { PassThrough } from 'node:stream'

import type { HarnessSidecarMessage } from '../src/protocol'
import { HarnessSessionService } from '../src/service'
import { startSidecar } from '../src/sidecar'
import { CONFIGURATION, FakeBackend, MemoryStore } from './fakes'

/** A host on the other end: it sends requests and waits for the answer to one by its id. */
function connect() {
  const backend = new FakeBackend()
  const input = new PassThrough()
  const messages: HarnessSidecarMessage[] = []
  const service = new HarnessSessionService(new Map([[backend.id, backend]]), new MemoryStore())
  const write = async (text: string) => {
    messages.push(JSON.parse(text))
  }
  const sidecar = startSidecar({ service, input, write })
  const send = (id: string, method: string, params?: unknown) =>
    input.write(`${JSON.stringify({ id, method, params })}\n`)
  const answer = async (id: string) => {
    for (;;) {
      const message = messages.find((sent) => sent.type === 'response' && sent.id === id)
      if (message) return message
      await Bun.sleep(1)
    }
  }
  const open = (sessionId: string) => {
    send(`open-${sessionId}`, 'session.create', { sessionId, configuration: CONFIGURATION })
    return answer(`open-${sessionId}`)
  }
  return { backend, input, messages, send, answer, open, ...sidecar }
}

test('runs a session from start to end', async () => {
  const host = connect()
  host.send('able', 'service.capabilities')
  expect(await host.answer('able')).toMatchObject({ result: [{ adapter: 'pi' }] })
  expect(await host.open('one')).toMatchObject({ result: { isResume: false } })

  host.send('turn', 'session.turn', { sessionId: 'one', prompt: 'hello' })
  expect(await host.answer('turn')).toMatchObject({ result: { completed: true } })
  expect(host.messages.filter((message) => message.id === 'turn')).toEqual([
    { type: 'turn.event', id: 'turn', event: { type: 'text-delta', text: 'reply:hello' } },
    { type: 'turn.event', id: 'turn', event: { type: 'finish', finishReason: 'stop' } },
    { type: 'response', id: 'turn', result: { completed: true } }
  ])

  host.send('stop', 'session.stop', { sessionId: 'one' })
  expect(await host.answer('stop')).toMatchObject({ result: { stopped: true } })
  await host.open('two')
  host.send('destroy', 'session.destroy', { sessionId: 'two' })
  expect(await host.answer('destroy')).toMatchObject({ result: { destroyed: true } })
})

test('answers other requests while a turn streams, so the turn can be cancelled', async () => {
  const host = connect()
  await host.open('one')
  host.send('turn', 'session.turn', { sessionId: 'one', prompt: 'wait' })
  host.send('able', 'service.capabilities')
  await host.answer('able')
  host.send('cancel', 'session.cancel', { sessionId: 'one' })
  expect(await host.answer('cancel')).toMatchObject({ result: { cancelled: true } })
  expect(await host.answer('turn')).toMatchObject({ result: { cancelled: true } })
})

test('answers errors and goes on', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
  const host = connect()
  host.input.write('not JSON\n')
  expect(await host.answer('unknown')).toHaveProperty('error')
  expect(warn).toHaveBeenCalledTimes(1)
  warn.mockRestore()

  host.send('stop', 'session.stop', { sessionId: 'none' })
  expect(await host.answer('stop')).toEqual({
    type: 'response',
    id: 'stop',
    error: 'Harness session is not active: none'
  })
  expect(await host.open('one')).toHaveProperty('result')
})

test('a shutdown stops the sessions, and nothing after it is answered', async () => {
  const host = connect()
  await host.open('one')
  host.send('bye', 'service.shutdown')
  host.send('late', 'service.capabilities')
  await host.finished
  expect(host.messages.at(-1)).toEqual({
    type: 'response',
    id: 'bye',
    result: { shutdown: true }
  })
  expect(host.backend.log).toEqual(['create one', 'stop one'])
})

test('stops the sessions when the host goes away or the process is told to end', async () => {
  const gone = connect()
  await gone.open('one')
  gone.input.end()
  await gone.finished
  expect(gone.backend.log).toContain('stop one')

  const ended = connect()
  await ended.open('one')
  ended.stop()
  await ended.finished
  expect(ended.backend.log).toContain('stop one')
})

test('a shutdown that fails says so and keeps the companion running', async () => {
  const host = connect()
  await host.open('stuck')
  host.send('bye', 'service.shutdown')
  expect(await host.answer('bye')).toMatchObject({ error: 'Harness shutdown failed' })
  expect(await host.open('one')).toHaveProperty('result')
  host.stop()
  expect(host.finished).rejects.toThrow('Harness shutdown failed')
})
