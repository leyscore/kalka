import { afterEach, describe, expect, test } from 'bun:test'

import { spawnACPProcess } from '@/app/ai/acp/process'
import { createACPTransport } from '@/app/ai/chat/transports'

import { fakeDesktop, pretendNavigator, WINDOWS } from '#tests/helpers/tauri/desktop'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

/** An agent the desktop shell runs, and how many times it closed on its own. */
async function startAgent() {
  const desktop = await fakeDesktop({
    'plugin:shell|spawn': 42,
    'plugin:shell|stdin_write': null,
    'plugin:shell|kill': null
  })
  const closed = { times: 0 }
  const agent = await spawnACPProcess({
    command: 'painter',
    args: ['--stdio'],
    logId: 'test',
    destroying: () => false,
    onUnexpectedClose: () => {
      closed.times++
    }
  })
  return { desktop, agent, closed }
}

describe('an agent run by the desktop app', () => {
  test('gets what is written to it and is read as it speaks', async () => {
    const { desktop, agent } = await startAgent()
    const output = agent.output.getReader()
    desktop.send({ event: 'Stdout', payload: [1, 2, 3] })
    expect(await output.read()).toEqual({ done: false, value: Uint8Array.of(1, 2, 3) })
    await agent.input.getWriter().write(Uint8Array.of(4, 5))
    await agent.child.kill()

    expect(desktop.calls).toEqual([
      {
        command: 'plugin:shell|spawn',
        args: expect.objectContaining({
          program: 'painter',
          args: ['--stdio'],
          options: expect.objectContaining({ encoding: 'raw', env: {} })
        })
      },
      { command: 'plugin:shell|stdin_write', args: { pid: 42, buffer: [4, 5] } },
      { command: 'plugin:shell|kill', args: { cmd: 'killChild', pid: 42 } }
    ])
  })

  test('that stops by itself ends its output with an error', async () => {
    const { desktop, agent, closed } = await startAgent()
    const reading = agent.output.getReader().read()
    desktop.send({ event: 'Terminated', payload: { code: 1, signal: null } })

    await expect(reading).rejects.toThrow('Agent process exited unexpectedly.')
    expect(closed.times).toBe(1)
  })

  test('is started through cmd on Windows, where it is a script', async () => {
    const browser = pretendNavigator({ userAgent: WINDOWS })
    try {
      const { desktop } = await startAgent()
      expect(desktop.calls[0].args).toMatchObject({
        program: 'cmd-painter',
        args: ['/c', 'painter', '--stdio']
      })
    } finally {
      browser.restore()
    }
  })

  test('works in the home folder', async () => {
    const desktop = await fakeDesktop({ 'plugin:path|resolve_directory': '/Users/me' })
    // The transport keeps the folder to itself.
    expect(await createACPTransport('acp:claude-code')).toHaveProperty('cwd', '/Users/me')
    expect(desktop.calls[0].args).toEqual({ directory: 21 })
  })
})
