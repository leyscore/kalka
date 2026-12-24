import { describe, expect, test } from 'bun:test'
import { existsSync, statSync } from 'node:fs'
import { rm } from 'node:fs/promises'

import { WebSocket } from 'ws'

import { startServer } from '../../src/server'
import { readDiscoveryFile } from '../../src/transport/discovery'
import { getDiscoveryPath } from '../../src/transport/paths'
import { expectDefined } from '../helpers/assert'
import { rawRequest, testSocketPath } from '../helpers/http'
import { expectSoon, publishedServer, runServer, SERVER_TOKEN } from '../helpers/running-server'
import { openSocket } from '../helpers/socket'

const hasSockets = process.platform !== 'win32'

describe('closing a server', () => {
  test('stops it answering and takes back its discovery file, once or twice', async () => {
    await using server = await runServer()
    expect(await publishedServer()).toMatchObject({ pid: process.pid, authToken: SERVER_TOKEN })
    expect((await server.request('/health')).status).toBe(200)

    await server.handle.close()
    expect(existsSync(await getDiscoveryPath())).toBe(false)
    await expect(server.request('/health')).rejects.toThrow()
    await expect(server.handle.close()).resolves.toBeUndefined()
  })

  test.skipIf(!hasSockets).each([true, false])(
    'removes its Unix socket (TCP as well: %p)',
    async (withTcp) => {
      const socketPath = expectDefined(testSocketPath(), 'socket path')
      await using server = await runServer({ socketPath, withTcp })
      expect(server.handle.socketPath).toBe(socketPath)
      expect(statSync(socketPath).isSocket()).toBe(true)
      await server.handle.close()
      expect(existsSync(socketPath)).toBe(false)
    }
  )

  test('takes back the discovery file without waiting for open sockets, then closes them', async () => {
    await using server = await runServer()
    const socket = await openSocket(server.socketURL)
    const discovery = await getDiscoveryPath()

    const closed = server.handle.close()
    await expectSoon(() => !existsSync(discovery), 'removal of the discovery file')
    await closed
    expect(socket.readyState).toBe(WebSocket.CLOSED)
  })
})

describe('servers side by side', () => {
  test('started at once both run, and one of them is published whole', async () => {
    const started = await Promise.all(
      ['token-a', 'token-b'].map((authToken) => runServer({ authToken }))
    )
    await using first = started[0]
    await using second = started[1]
    expect(first.handle.httpPort).toBeGreaterThan(0)
    expect(second.handle.httpPort).toBeGreaterThan(0)
    expect(first.handle.httpPort).not.toBe(second.handle.httpPort)
    for (const server of started) expect((await server.health()).status).toBe('no_app')

    const published = await publishedServer()
    expect(published?.pid).toBe(process.pid)
    expect(['token-a', 'token-b']).toContain(published?.authToken ?? '')
  }, 15_000)

  test('leave the discovery file of the other alone', async () => {
    await using first = await runServer({ authToken: 'token-a' })
    await using second = await runServer({ authToken: 'token-b' })
    await first.handle.close()
    expect((await second.health()).status).toBe('no_app')
    expect((await publishedServer())?.authToken).toBe('token-b')
  }, 15_000)

  test('cannot share a port, and the first keeps it', async () => {
    await using server = await runServer()
    const { httpPort } = server.handle
    await expect(runServer({ httpPort, authToken: 'other' })).rejects.toThrow()
    expect((await server.health()).status).toBe('no_app')
  })

  test.skipIf(!hasSockets)('cannot share a Unix socket, and the first keeps it', async () => {
    const socketPath = expectDefined(testSocketPath(), 'socket path')
    await using _first = await runServer({ socketPath, withTcp: false })
    await expect(runServer({ socketPath, withTcp: false, authToken: 'other' })).rejects.toThrow()
    expect((await rawRequest(socketPath, '/health')).status).toBe(200)
  })
})

test('a discovery file left by a process that has died is ignored', async () => {
  const child = Bun.spawn([process.execPath, '-e', 'setTimeout(() => {}, 999999)'])
  child.kill()
  await child.exited

  // The path is this test process's own (see discovery-isolation.ts), with no server running.
  const path = await getDiscoveryPath()
  await Bun.write(
    path,
    JSON.stringify({
      pid: child.pid,
      socketPath: '/tmp/nonexistent-mcp.sock',
      httpPort: 9999,
      authRequired: true,
      authToken: 'left-behind',
      version: '0.1.0-test',
      startedAt: new Date().toISOString()
    })
  )
  try {
    expect(await publishedServer()).toMatchObject({ pid: child.pid })
    expect(await readDiscoveryFile()).toBeNull()
  } finally {
    await rm(path)
  }
})

/**
 * The app gives the servers it starts `appAttachTimeoutMs`: one that no app claims, after a crash
 * or a reload, would otherwise hold its port and its discovery file for good.
 */
describe('a server that waits for an app only so long', () => {
  /** Whether it has shut down, as clients see it. */
  const gone = (request: Promise<Response>) => expect(request).rejects.toThrow()

  test('shuts down when none attaches', async () => {
    await using server = await runServer({ appAttachTimeoutMs: 50 })
    const discovery = await getDiscoveryPath()
    expect(existsSync(discovery)).toBe(true)
    await Bun.sleep(300)
    await gone(server.request('/health'))
    expect(existsSync(discovery)).toBe(false)
  })

  test('stays up while one is attached', async () => {
    await using server = await runServer({ appAttachTimeoutMs: 100 })
    await server.app()
    await Bun.sleep(300)
    expect((await server.health()).status).toBe('ok')
  })

  test('shuts down when the app has left for that long', async () => {
    await using server = await runServer({ appAttachTimeoutMs: 75 })
    ;(await server.app()).close()
    await Bun.sleep(300)
    await gone(server.request('/health'))
  })

  test('stays up when the app comes back in time', async () => {
    await using server = await runServer({ appAttachTimeoutMs: 150 })
    ;(await server.app()).close()
    await server.until('no_app')
    await server.app()
    await Bun.sleep(250)
    expect((await server.health()).status).toBe('ok')
  })

  test('refuses a wait that no timer can hold', async () => {
    const start = (appAttachTimeoutMs: number) =>
      startServer({ appAttachTimeoutMs, socketPath: testSocketPath() })
    await expect(start(2 ** 31)).rejects.toThrow(
      'appAttachTimeoutMs must be in the range 0–2147483647'
    )
    await expect(start(Number.POSITIVE_INFINITY)).rejects.toThrow(
      'appAttachTimeoutMs must be a safe integer'
    )
  })
})
