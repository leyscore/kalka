import { describe, expect, it } from 'bun:test'
import { relative, isAbsolute } from 'node:path'

import { startServer } from '#mcp/server'
import { getDiscoveryPath, getSocketPath, platformDir } from '#mcp/transport/paths'

import {
  isAliveFromKillError,
  isProcessAlive,
  MCP_TEST_RUNTIME_DIR
} from '#tests/helpers/mcp/discovery-isolation'
import { testSocketPath } from '#tests/helpers/mcp/server'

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

  it('hands each test server its own socket outside the real profile', () => {
    if (process.platform === 'win32') return
    const first = testSocketPath()
    const second = testSocketPath()
    expect(first).not.toBe(second)
    for (const path of [first, second]) {
      expect(path).not.toBeNull()
      if (path) expect(inRealProfile(path)).toBe(false)
    }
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

  it('returns true for the current (live) process', () => {
    // The stale-dir sweep must never treat the running process as dead.
    expect(isProcessAlive(process.pid)).toBe(true)
  })

  it('treats EPERM (process exists but is unsignalable) as alive', () => {
    // The destructive sweep must NOT delete a dir whose process may exist.
    // This is the defect flagged in scratch/review-01.md.
    const err = new Error('Operation not permitted') as NodeJS.ErrnoException
    err.code = 'EPERM'
    expect(isAliveFromKillError(err)).toBe(true)
  })

  it('treats ESRCH (no such process) as dead', () => {
    const err = new Error('No such process') as NodeJS.ErrnoException
    err.code = 'ESRCH'
    expect(isAliveFromKillError(err)).toBe(false)
  })

  it('treats an error without a code as alive', () => {
    expect(isAliveFromKillError(new Error('unknown'))).toBe(true)
  })

  it('treats a non-Error throw as alive', () => {
    expect(isAliveFromKillError('not an error')).toBe(true)
  })
})
