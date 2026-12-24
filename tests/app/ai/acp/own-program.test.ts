import { afterEach, expect, test } from 'bun:test'

import { ACP_AGENTS } from '@kalka/core/constants'

import { otherKalkaServers, ownProgram } from '@/app/ai/acp/own-program'
import { ACPChatTransport } from '@/app/ai/acp/transport'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

const OWN = { CLAUDE_CODE_EXECUTABLE: '/bin/claude' }

/** A transport whose sessions start only on the programs `works` accepts, and those it tried. */
function transportWhere(works: (program: object) => boolean) {
  const transport = new ACPChatTransport({ agentDef: ACP_AGENTS[0] })
  const tried: object[] = []
  Reflect.set(transport, 'startSession', async (program = {}) => {
    tried.push(program)
    if (!works(program)) throw new Error('Would not start')
    return {}
  })
  return { tried, start: () => Reflect.get(transport, 'start').call(transport) }
}

test('the desktop app is asked for the program of an agent that has an adapter', async () => {
  const asked: unknown[] = []
  await mockTauriIPC((command, args) => {
    asked.push([command, args])
    return OWN
  })
  expect(await ownProgram('claude-code')).toEqual(OWN)
  expect(await ownProgram('gemini-cli')).toEqual({})
  expect(asked).toEqual([['newer_agent_program', { agent: 'claude-code' }]])

  await mockTauriIPC(() => {
    throw new Error('unknown command')
  })
  expect(await ownProgram('codex'), 'the adapter still has its copy').toEqual({})
})

test('only Codex has its other connections to Kalka turned off', async () => {
  const off = { kalka: { url: 'https://app.kalka.design/mcp', enabled: false as const } }
  await mockTauriIPC(() => off)
  expect(await otherKalkaServers('codex')).toEqual(off)
  expect(await otherKalkaServers('claude-code')).toEqual({})

  await mockTauriIPC(() => ({ kalka: { url: 'https://app.kalka.design/mcp' } }))
  expect(await otherKalkaServers('codex'), 'an entry that is not off').toEqual({})
})

test('a program that does not start gives way to the one the adapter brings', async () => {
  await mockTauriIPC(() => OWN)
  const good = transportWhere(() => true)
  await good.start()
  expect(good.tried).toEqual([OWN])

  const bad = transportWhere((program) => !('CLAUDE_CODE_EXECUTABLE' in program))
  await bad.start()
  expect(bad.tried).toEqual([OWN, {}])

  const next = transportWhere(() => true)
  await next.start()
  expect(next.tried, 'it is not tried again').toEqual([{}])
})
