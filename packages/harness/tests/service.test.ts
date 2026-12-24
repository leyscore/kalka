import { describe, expect, test } from 'bun:test'

import { HarnessSessionService } from '../src/service'
import { CONFIGURATION, FakeBackend, MemoryStore, savedBy } from './fakes'

const turn = (prompt: string, signal?: AbortSignal) => ({ sessionId: 'one', prompt, signal })

function setup(sessionResume?: 'live-process' | 'persistent') {
  const backend = new FakeBackend(sessionResume)
  const store = new MemoryStore()
  const service = new HarnessSessionService(new Map([[backend.id, backend]]), store)
  return {
    backend,
    store,
    service,
    start: (id: string) => service.createSession({ sessionId: id, configuration: CONFIGURATION })
  }
}

describe('sessions', () => {
  test('reports what each backend can do', () => {
    const { service, backend } = setup()
    expect(service.capabilities()).toEqual([{ ...backend.capabilities, sandboxes: ['just-bash'] }])
    expect(new HarnessSessionService(new Map(), new MemoryStore()).capabilities()).toEqual([])
  })

  test('a stopped session resumes from what its backend saved', async () => {
    const { service, store, start } = setup()
    expect(await start('one')).toEqual({ isResume: false })
    await service.stopSession('one')
    expect(store.states.get('one')).toEqual(savedBy('pi', { sessionId: 'one' }))
    expect(await start('one')).toEqual({ isResume: true })
  })

  test('a destroyed session leaves nothing to resume', async () => {
    const { service, store, backend, start } = setup()
    store.states.set('one', savedBy('pi'))
    await start('one')
    await service.destroySession('one')
    expect(store.states.size).toBe(0)
    expect(backend.log).toEqual(['create one', 'destroy one'])
  })

  test('a backend that resumes only while it runs starts afresh and drops saved state', async () => {
    const { service, store, start } = setup('live-process')
    await start('one')
    await service.stopSession('one')
    expect(await start('one')).toEqual({ isResume: false })
    expect(store.states.size).toBe(0)
  })

  test.each(['live-process', 'persistent'] as const)(
    "a %s backend refuses another backend's state and leaves it alone",
    async (sessionResume) => {
      const { store, backend, start } = setup(sessionResume)
      store.states.set('one', savedBy('other'))
      expect(start('one')).rejects.toThrow('Harness state belongs to other, not pi')
      expect(store.states.has('one')).toBeTrue()
      expect(backend.log).toEqual([])
    }
  )

  test('refuses a second session with an id, an unknown adapter and an inactive session', async () => {
    const { service, start } = setup()
    await start('one')
    expect(start('one')).rejects.toThrow('Harness session already active: one')
    expect(
      new HarnessSessionService(new Map(), new MemoryStore()).createSession({
        sessionId: 'one',
        configuration: CONFIGURATION
      })
    ).rejects.toThrow('Harness adapter is unavailable: pi')
    expect(service.stopSession('two')).rejects.toThrow('Harness session is not active: two')
    expect(() => service.cancelTurn('two')).toThrow('Harness session is not active: two')
  })

  test('shutdown stops every session it can and reports the others', async () => {
    const { service, backend, store, start } = setup()
    for (const id of ['one', 'stuck', 'two']) await start(id)
    expect(service.shutdown()).rejects.toThrow('Harness shutdown failed')
    await Bun.sleep(0)
    expect(backend.log.slice(3)).toEqual(['stop one', 'stop two'])
    expect([...store.states.keys()]).toEqual(['one', 'two'])
  })
})

describe('turns', () => {
  test('stream what the backend says', async () => {
    const { service, start } = setup()
    await start('one')
    expect(await Array.fromAsync(service.runTurn(turn('hello')))).toEqual([
      { type: 'text-delta', text: 'reply:hello' },
      { type: 'finish', finishReason: 'stop' }
    ])
    expect(service.lastTurnCancelled('one')).toBeFalse()
  })

  test('run one at a time in a session', async () => {
    const { service, start } = setup()
    await start('one')
    const running = service.runTurn(turn('wait'))[Symbol.asyncIterator]()
    await running.next()
    expect(Array.fromAsync(service.runTurn(turn('hello')))).rejects.toThrow(
      'Harness turn already active: one'
    )
    service.cancelTurn('one')
    expect(await running.next()).toMatchObject({ done: true })
  })

  test('say they were cut short, by the service or by the caller, until one finishes', async () => {
    const { service, start } = setup()
    await start('one')
    for await (const _event of service.runTurn(turn('wait'))) service.cancelTurn('one')
    expect(service.lastTurnCancelled('one')).toBeTrue()

    await Array.fromAsync(service.runTurn(turn('hello')))
    expect(service.lastTurnCancelled('one')).toBeFalse()

    const caller = new AbortController()
    for await (const _event of service.runTurn(turn('wait', caller.signal))) caller.abort()
    expect(service.lastTurnCancelled('one')).toBeTrue()
  })
})
