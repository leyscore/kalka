import { describe, expect, it } from 'bun:test'
import { relative, isAbsolute } from 'node:path'

import { startServer } from '#mcp/server'
import { getDiscoveryPath, getSocketPath, platformDir } from '#mcp/transport/paths'

import {
  isAliveFromKillError,
  isProcessAlive,
  MCP_TEST_RUNTIME_DIR
} from '#tests/helpers/mcp/discovery-isolation'

/** Whether `path` is the real profile directory or inside it. */
function inRealProfile(path: string): boolean {
  const rel = relative(platformDir(), path)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

describe('MCP test runtime isolation', () => {
  // A running Kalka app holds the real profile's socket and discovery file:
  // a test that binds or removes them fails with EADDRINUSE or breaks the app.
  it('resolves the default socket and discovery file outside the real profile', async () => {
    const socket = await getSocketPath()
    const discovery = await getDiscoveryPath()
    expect(inRealProfile(socket)).toBe(false)
    expect(inRealProfile(discovery)).toBe(false)
    expect(socket.startsWith(MCP_TEST_RUNTIME_DIR)).toBe(true)
    expect(discovery.startsWith(MCP_TEST_RUNTIME_DIR)).toBe(true)
  })

  it('starts a server without an explicit socket away from the real profile', async () => {
    const handle = await startServer({ httpPort: 0, withTcp: true, authToken: 'isolation-token' })
    try {
      if (handle.socketPath) expect(inRealProfile(handle.socketPath)).toBe(false)
      expect(handle.httpPort).not.toBe(7600)
    } finally {
      await handle.close()
    }
  })
})

describe('the sweep of folders left by earlier test runs', () => {
  const failure = (code: string) => Object.assign(new Error(code), { code })

  it('spares the folder of this run', () => {
    expect(isProcessAlive(process.pid)).toBe(true)
  })

  it('takes a process for dead only when the system says there is none', () => {
    expect(isAliveFromKillError(failure('ESRCH'))).toBe(false)
    // EPERM means that it runs and belongs to someone else; the rest means that nobody knows.
    for (const unclear of [failure('EPERM'), new Error('unknown'), 'not an error']) {
      expect(isAliveFromKillError(unclear)).toBe(true)
    }
  })
})
