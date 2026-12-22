import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { tokenFor } from '@/app/automation/mcp/discovery'
import { readAutomationHealth, spawnMCPIfNeeded } from '@/app/automation/mcp/spawn'
import { APP_VERSION } from '@/app/runtime/version'

import { fetchStub } from '#tests/helpers/fetch'
import { fakeDesktop, pretendNavigator } from '#tests/helpers/tauri/desktop'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

const realFetch = globalThis.fetch
let browser: ReturnType<typeof pretendNavigator> | undefined

afterEach(async () => {
  await clearTauriMocks()
  browser?.restore()
  globalThis.fetch = realFetch
})

interface System {
  platform: Navigator['platform']
  home: string
  separator: string
}

const LINUX: System = { platform: 'Linux x86_64', home: '/home/me', separator: '/' }
const WINDOWS: System = { platform: 'Win32', home: 'C:\\Users\\me', separator: '\\' }

/** A computer with these files and no others. */
async function computer({ platform, home, separator }: System, files: Map<string, string>) {
  browser = pretendNavigator({ platform })
  await fakeDesktop({
    'plugin:path|resolve_directory': home,
    'plugin:path|join': ({ paths }: { paths: string[] }) => paths.join(separator),
    'plugin:fs|exists': ({ path }: { path: string }) => files.has(path),
    'plugin:fs|read_text_file': ({ path }: { path: string }) =>
      new TextEncoder().encode(files.get(path))
  })
}

const signedBy = (authToken: string) => JSON.stringify({ authToken })
const health = { status: 'ok' as const, version: APP_VERSION, authRequired: true }

test('a server that runs is joined, until another takes its place', async () => {
  const usual = '/home/me/.kalka/mcp.json'
  const files = new Map([[usual, signedBy('first')]])
  await computer(LINUX, files)
  const asked = spyOn(globalThis, 'fetch').mockImplementation(
    fetchStub(async () => Response.json(health))
  )
  const sentToken = async () => {
    await readAutomationHealth()
    return new Headers(asked.mock.lastCall?.[1]?.headers).get('authorization')
  }

  const server = await spawnMCPIfNeeded()
  expect(server).toMatchObject({ authToken: 'first', managed: false })
  expect(await sentToken()).toBe('Bearer first')
  expect(await server?.isThere?.()).toBe(true)

  // The next server first has its file still to write, and then a token of its own.
  files.set(usual, '')
  expect(await server?.isThere?.()).toBe(true)
  files.set(usual, signedBy('second'))
  expect(await server?.isThere?.()).toBe(false)

  await server?.disconnect()
  expect(await sentToken()).toBeNull()
})

describe('a server that names another place for its file', () => {
  const found = async (on: System, discoveryPath: string, usual?: string) => {
    const files = new Map([[discoveryPath, signedBy('named')]])
    if (usual) files.set(usual, signedBy('usual'))
    await computer(on, files)
    return tokenFor({ ...health, discoveryPath }).catch(() => 'refused')
  }

  test.each([
    [LINUX, '/home/me/run/mcp.json'],
    [WINDOWS, 'C:\\Users\\me\\run\\mcp.json']
  ])('is believed under the home folder of %o', async (on, path) => {
    expect(await found(on, path)).toBe('named')
  })

  test.each([
    [LINUX, '/tmp/mcp.json'],
    [LINUX, '/home/me-too/mcp.json'],
    [LINUX, '/home/me/../you/mcp.json'],
    [LINUX, '/home/me/other.json'],
    [WINDOWS, 'C:\\Users\\me\\..\\you\\mcp.json']
  ])('is not believed anywhere else on %o: %s', async (on, path) => {
    expect(await found(on, path)).toBe('refused')
  })

  test('is not believed when there is a file in the usual place', async () => {
    const usual = '/home/me/.kalka/mcp.json'
    expect(await found(LINUX, '/home/me/run/mcp.json', usual)).toBe('usual')
  })
})
