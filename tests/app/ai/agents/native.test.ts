import { afterEach, describe, expect, test } from 'bun:test'

import type { Channel } from '@tauri-apps/api/core'

import { installPackage, lookupAgents } from '@/app/ai/agents/native'
import { createDeferred } from '@/app/runtime/deferred'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

const PID = 42

afterEach(clearTauriMocks)

describe('lookupAgents', () => {
  test('passes on what the desktop app found', async () => {
    const answer = {
      executables: { claude: '/bin/claude', npm: null },
      versions: { '@kalka-design/mcp-http': '0.15.1' },
      searchPath: '/bin'
    }
    await mockTauriIPC((command) => (command === 'agent_lookup' ? answer : null))
    expect(await lookupAgents()).toEqual(answer)
  })

  test('refuses an answer that makes no sense', async () => {
    await mockTauriIPC(() => ({ executables: { claude: true }, versions: {}, searchPath: '/bin' }))
    await expect(lookupAgents()).rejects.toThrow()
  })
})

/** An npm that does as it is told: `report` says how it goes, `kill` that it was stopped. */
async function mockNpm(pid: Promise<number> | number = PID) {
  const calls: Array<{ command: string; args: unknown }> = []
  const events = createDeferred<Channel>()
  const killed = createDeferred<undefined>()
  await mockTauriIPC((command, args) => {
    calls.push({ command, args })
    if (command === 'plugin:shell|kill') killed.resolve(undefined)
    if (command !== 'plugin:shell|spawn') return null
    events.resolve((args as { onEvent: Channel }).onEvent)
    return pid
  })
  return {
    calls,
    killed: killed.promise,
    report: async (event: string, payload: unknown) =>
      (await events.promise).onmessage({ event, payload })
  }
}

describe('installPackage', () => {
  test('has npm install it for the whole computer, from the public registry', async () => {
    const npm = await mockNpm()
    const installation = installPackage('@agentclientprotocol/codex-acp', '/agents/bin')
    await npm.report('Terminated', { code: 0, signal: null })
    await installation
    expect(npm.calls).toEqual([
      {
        command: 'plugin:shell|spawn',
        args: expect.objectContaining({
          program: 'npm',
          args: expect.arrayContaining([
            '--global',
            '@agentclientprotocol/codex-acp',
            '--registry=https://registry.npmjs.org'
          ]),
          options: expect.objectContaining({ env: { PATH: '/agents/bin' } })
        })
      }
    ])
  })

  test('fails when npm does, which has then stopped by itself', async () => {
    const npm = await mockNpm()
    const installation = installPackage('codex-acp', '/bin')
    await npm.report('Terminated', { code: 1, signal: null })
    await expect(installation).rejects.toThrow('Adapter installation failed.')
    expect(npm.calls).toHaveLength(1)
  })

  test('stops an npm that failed before its process was known', async () => {
    const pid = createDeferred<number>()
    const npm = await mockNpm(pid.promise)
    const installation = installPackage('codex-acp', '/bin')
    await npm.report('Error', 'private npm details')
    await expect(installation).rejects.toThrow('Adapter installation failed.')
    pid.resolve(PID)
    await npm.killed
    expect(npm.calls.at(-1)?.args).toMatchObject({ pid: PID })
  })
})
