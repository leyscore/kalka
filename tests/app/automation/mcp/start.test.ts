import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import {
  getAutomationAuthToken,
  getAutomationStartupFailure,
  spawnMCPIfNeeded
} from '@/app/automation/mcp/spawn'
import { APP_VERSION } from '@/app/runtime/version'

import { fetchStub } from '#tests/helpers/fetch'
import { fakeDesktop, MAC, pretendNavigator, WINDOWS } from '#tests/helpers/tauri/desktop'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

const realFetch = globalThis.fetch
let browser: ReturnType<typeof pretendNavigator>

beforeEach(() => {
  browser = pretendNavigator({ userAgent: MAC, platform: 'Linux x86_64' })
})

afterEach(async () => {
  await clearTauriMocks()
  Reflect.deleteProperty(globalThis, 'location')
  browser.restore()
  globalThis.fetch = realFetch
})

const HOME = '/home/me'
const NOTE = `${HOME}/.kalka/mcp.json`
const QUICK = { earlyExitMs: 5, healthPollMs: 5 }

type Spawned = { onEvent: { onmessage: (event: unknown) => void } }

/**
 * A computer where the MCP server is installed but not running. Once started, `spawn` says what
 * becomes of it; the server answers health checks and leaves its note only when `healthy`.
 */
async function computer({
  spawn = () => 77,
  healthy = false,
  installed = true
}: {
  spawn?: (server: Spawned) => number
  healthy?: boolean
  installed?: boolean
} = {}) {
  let running = false
  spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async () =>
      running && healthy
        ? Response.json({
            status: 'ok',
            version: APP_VERSION,
            authRequired: true,
            discoveryPath: NOTE
          })
        : new Response('', { status: 404 })
    )
  )
  const desktop = await fakeDesktop({
    mcp_lookup: { available: installed, path: null, searched: ['/usr/local/bin', '/opt/bin'] },
    'plugin:path|resolve_directory': HOME,
    'plugin:path|join': ({ paths }: { paths: string[] }) => paths.join('/'),
    'plugin:fs|exists': () => running && healthy,
    'plugin:fs|read_text_file': ({ path }: { path: string }) =>
      new TextEncoder().encode(path === NOTE ? JSON.stringify({ authToken: 'from note' }) : ''),
    'plugin:shell|kill': null,
    'plugin:shell|spawn': (server: Spawned) => {
      running = true
      return spawn(server)
    }
  })
  Object.assign(globalThis, { location: { origin: 'app://kalka' } })
  return desktop
}

describe('starting the MCP server', () => {
  test('gives it the port, the home folder and a key, and uses the key it notes down', async () => {
    const desktop = await computer({ healthy: true })
    const server = await spawnMCPIfNeeded(QUICK)

    expect(desktop.calls.find(({ command }) => command === 'plugin:shell|spawn')?.args).toEqual(
      expect.objectContaining({
        program: 'kalka-mcp-http',
        args: [],
        options: expect.objectContaining({
          env: expect.objectContaining({
            PORT: '7600',
            KALKA_MCP_AUTH_TOKEN: expect.stringMatching(/^[0-9a-f]{64}$/),
            KALKA_MCP_CORS_ORIGIN: 'app://kalka',
            KALKA_MCP_TCP: '1',
            KALKA_MCP_ROOT: HOME,
            KALKA_MCP_APP_TIMEOUT_MS: '30000'
          })
        })
      })
    )
    expect(server).toMatchObject({ authToken: 'from note', managed: true })
    expect(await getAutomationAuthToken()).toBe('from note')
    expect(getAutomationStartupFailure()).toBeNull()

    // It keeps talking while it runs, and ends with the app.
    desktop.send({ event: 'Stderr', payload: [119, 97, 114, 110] })
    await server?.disconnect()
    expect(desktop.calls.at(-1)).toEqual({
      command: 'plugin:shell|kill',
      args: { cmd: 'killChild', pid: 77 }
    })
  })

  test('says why when the server stops at once, in whatever language', async () => {
    browser.restore()
    browser = pretendNavigator({ userAgent: WINDOWS, platform: 'Win32' })
    await computer({
      spawn: ({ onEvent }) => {
        queueMicrotask(() => {
          const said = [...new TextEncoder().encode('No se encuentra el archivo')]
          onEvent.onmessage({ event: 'Stderr', payload: said })
          onEvent.onmessage({ event: 'Terminated', payload: { code: 1, signal: null } })
        })
        return 88
      }
    })
    expect(await spawnMCPIfNeeded()).toBeNull()
    expect(getAutomationStartupFailure()).toEqual({
      code: 'exited',
      detail: 'code=1 signal=null No se encuentra el archivo'
    })
    await expect(getAutomationAuthToken()).rejects.toThrow(
      'MCP server exited before startup completed (code 1, signal null): No se encuentra'
    )
  })

  test('says so when the system does not allow it', async () => {
    await computer({
      spawn: () => {
        throw new Error('shell permission denied')
      }
    })
    expect(await spawnMCPIfNeeded()).toBeNull()
    expect(getAutomationStartupFailure()?.code).toBe('permission-denied')
    await expect(getAutomationAuthToken()).rejects.toThrow('shell permission denied')
  })

  test('says where it looked when the server is not installed', async () => {
    const desktop = await computer({ installed: false })
    expect(await spawnMCPIfNeeded()).toBeNull()
    expect(getAutomationStartupFailure()).toEqual({
      code: 'not-installed',
      detail: '/usr/local/bin, /opt/bin'
    })
    await expect(getAutomationAuthToken()).rejects.toThrow('MCP automation is not installed')
    expect(desktop.commands()).not.toContain('plugin:shell|spawn')
  })
})
