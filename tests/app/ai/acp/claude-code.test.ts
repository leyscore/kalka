import { afterEach, expect, test } from 'bun:test'

import { ACP_AGENTS } from '@kalka/core/constants'

import { ownClaudeCode } from '@/app/ai/acp/claude-code'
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

test("only Claude Code runs the person's own program, when there is a newer one", async () => {
  await mockTauriIPC((command) => (command === 'newer_claude_code' ? '/bin/claude' : null))
  expect(await ownClaudeCode('claude-code')).toEqual(OWN)
  expect(await ownClaudeCode('codex')).toEqual({})
  await mockTauriIPC(() => null)
  expect(await ownClaudeCode('claude-code')).toEqual({})
})

test('a program that does not start gives way to the one the adapter brings', async () => {
  await mockTauriIPC(() => '/bin/claude')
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
