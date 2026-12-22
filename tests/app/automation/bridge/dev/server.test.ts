import { describe, expect, test } from 'bun:test'
import { spawn } from 'node:child_process'

import { serverEnvironment } from '@/app/automation/bridge/dev/environment'
import { untilHealthy } from '@/app/automation/bridge/dev/health'
import { childReady } from '@/app/automation/bridge/dev/ready'

import { fetchStub } from '#tests/helpers/fetch'

const address = {
  httpPort: 7600,
  corsOrigin: 'http://localhost:1420',
  socketPath: '/tmp/kalka.sock',
  discoveryPath: '/tmp/mcp.json'
}
const configuration = {
  scope: 'selection' as const,
  rootDirectory: '/designs',
  disabledTools: ['eval', 'delete_node'],
  authenticationEnabled: false
}

describe('the environment of the development MCP server', () => {
  test('carries the configuration, and says when authentication is off', () => {
    const shell = { PATH: '/bin', KALKA_MCP_AUTH_TOKEN: 'from-the-shell' }
    expect(serverEnvironment(shell, address, configuration, 'token')).toEqual({
      PATH: '/bin',
      PORT: '7600',
      KALKA_MCP_TCP: '1',
      KALKA_MCP_AUTH_TOKEN: '',
      KALKA_MCP_CORS_ORIGIN: 'http://localhost:1420',
      KALKA_MCP_SOCKET: '/tmp/kalka.sock',
      KALKA_MCP_DISCOVERY_PATH: '/tmp/mcp.json',
      KALKA_MCP_ROOT: '/designs',
      KALKA_MCP_DISABLED_TOOLS: 'eval,delete_node',
      KALKA_MCP_SCOPE: 'selection'
    })
  })

  test('has no socket of another server where the platform has none', () => {
    const shell = { KALKA_MCP_SOCKET: '/tmp/other.sock' }
    const secured = { ...configuration, authenticationEnabled: true }
    const env = serverEnvironment(shell, { ...address, socketPath: null }, secured, 'token')
    expect(env).not.toHaveProperty('KALKA_MCP_SOCKET')
    expect(env.KALKA_MCP_AUTH_TOKEN).toBe('token')
  })
})

/** A child that prints `script`'s output on its error stream. */
const printing = (script: string) =>
  spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'ignore', 'pipe'] })

describe('the readiness marker', () => {
  test('counts when it comes in two pieces', async () => {
    const write = 'const say = (text) => process.stderr.write(text)'
    const child = printing(`${write}; say("ready:"); setTimeout(() => say("test\\n"), 10)`)
    expect(await childReady(child, 'ready:test')).toBeUndefined()
  })

  test('is missed when the child exits, whatever else it said', async () => {
    const waiting = childReady(printing('console.error("HTTP healthy")'), 'ready:test')
    await expect(waiting).rejects.toThrow('exited before readiness')
  })

  test('is not waited for without end', async () => {
    const child = printing('setTimeout(() => {}, 5000)')
    await expect(childReady(child, 'ready:test', 20)).rejects.toThrow('timed out')
    child.kill()
  })

  test('is not waited for when the child cannot start', async () => {
    const child = spawn('/nowhere/bun', [], { stdio: ['ignore', 'ignore', 'pipe'] })
    await expect(childReady(child, 'ready:test')).rejects.toThrow('ENOENT')
  })
})

describe('the health check', () => {
  test('goes on while Portless answers in place of the server, without credentials', async () => {
    const answers = [404, 404, 200]
    const seen: Array<[url: string, authorized: boolean]> = []
    const fetcher = fetchStub(async (input, init) => {
      seen.push([String(input), new Headers(init?.headers).has('authorization')])
      return new Response(null, { status: answers.shift() ?? 500 })
    })
    await untilHealthy('wss://feature.mcp.kalka.localhost', { fetcher })
    const asked: [string, boolean] = ['https://feature.mcp.kalka.localhost/health', false]
    expect(seen).toEqual([asked, asked, asked])
  })

  test('ends with the server, before asking and while an answer is on its way', async () => {
    let asked = 0
    const wait = (lives: number) =>
      untilHealthy('ws://localhost:7682', {
        fetcher: fetchStub(async () => {
          asked++
          return new Response(null)
        }),
        assertRunning() {
          if (lives-- <= 0) throw new Error('child exited')
        }
      })
    await expect(wait(0)).rejects.toThrow('child exited')
    expect(asked).toBe(0)
    await expect(wait(1)).rejects.toThrow('child exited')
    expect(asked).toBe(1)
  })
})
