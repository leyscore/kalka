import { randomUUID } from 'node:crypto'
import { readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Test preload: isolate the MCP runtime files so `bun test` runs never touch
 * the real `~/Library/Application Support/Kalka/` (or its Linux/Windows
 * equivalent), where a running Kalka desktop app keeps them.
 *
 * Discovery file: deleting the real `mcp.json` while the app is running breaks
 * every MCP client, because it is the only place the server's auth token is
 * published. The engine tests in tests/engine/mcp/** call
 * startServer()/handle.close(), which write and then remove it.
 *
 * Socket: a server started without an explicit `socketPath` binds the
 * platform `mcp.sock`, which fails with EADDRINUSE while the app holds it.
 * Tests pass `testSocketPath()` from tests/helpers/mcp/server.ts; this
 * default catches any that do not.
 *
 * Honored via KALKA_MCP_DISCOVERY_PATH and KALKA_MCP_SOCKET in
 * packages/mcp/src/transport/paths.ts. Per-process temp directory so
 * parallel bun workers don't collide; a random suffix guarantees that PID
 * reuse after a crash cannot reuse a stale directory. The name stays short
 * because macOS limits a Unix socket path to 104 bytes. Operator-provided
 * values are respected.
 */
export const MCP_TEST_RUNTIME_DIR = join(
  tmpdir(),
  `kalka-mcp-test-${process.pid}-${randomUUID().slice(0, 8)}`
)
let ownsDiscoveryPath = false
if (!process.env.KALKA_MCP_DISCOVERY_PATH) {
  process.env.KALKA_MCP_DISCOVERY_PATH = join(MCP_TEST_RUNTIME_DIR, 'mcp.json')
  ownsDiscoveryPath = true
}
if (!process.env.KALKA_MCP_SOCKET) {
  process.env.KALKA_MCP_SOCKET = join(MCP_TEST_RUNTIME_DIR, 'mcp.sock')
}

/**
 * Decides liveness from a `process.kill(pid, 0)` error.
 *
 * POSIX `kill(pid, 0)` throws:
 *   - ESRCH: no such process            => dead
 *   - EPERM: process exists but we lack => ALIVE (we just can't signal it)
 *            permission to signal it
 *
 * For a DESTRUCTIVE cleanup sweep, EPERM must be treated as "alive": the
 * process exists, so its temp dir must never be deleted. (Root never sees
 * EPERM — it bypasses permission checks, so `kill` succeeds for any live PID
 * regardless of owner. EPERM only arises for a non-root user probing another
 * user's live PID, e.g. on a shared, non-sticky temp directory.) Unknown
 * error shapes are also treated as "alive" — conservative: don't clean up
 * resources if we're not sure the process is dead. Only ESRCH (no such
 * process) is treated as "not alive".
 *
 * Exported (and kept pure) so the EPERM branch is unit-testable without
 * monkey-patching `process.kill`.
 */
export function isAliveFromKillError(e: unknown): boolean {
  if (e instanceof Error && 'code' in e) {
    return (e as NodeJS.ErrnoException).code !== 'ESRCH'
  }
  return true
}

/**
 * Returns true if the given PID is (or may be) alive, via a zero-signal probe
 * (`process.kill(pid, 0)`). See `isAliveFromKillError` for the EPERM rationale.
 */
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return isAliveFromKillError(e)
  }
}

/**
 * Best-effort cleanup of stale temp dirs from previous (crashed/killed) test
 * runs. bun's test runner does not emit 'exit'/'beforeExit' reliably, so we
 * cannot rely on a process-exit handler. Instead, sweep $TMPDIR at startup for
 * our own `kalka-mcp-test-<pid>` dirs (with or without a UUID suffix)
 * whose owner PID is no longer alive. Live PIDs (concurrent runs) are skipped;
 * the current run's dir does not exist yet at this point so it is never touched.
 */
if (ownsDiscoveryPath) {
  // Matches both the old format (kalka-mcp-test-<pid>) and the new
  // UUID-suffixed format (kalka-mcp-test-<pid>-<uuid>) so leftovers
  // from either naming convention are swept. The PID is always capture group 1.
  const stalePattern = /^kalka-mcp-test-(\d+)(?:-[a-f0-9-]+)?$/
  let entries: string[] = []
  try {
    entries = readdirSync(tmpdir())
  } catch {
    void 0
  }
  for (const name of entries) {
    const match = stalePattern.exec(name)
    if (!match) continue
    const pid = Number.parseInt(match[1], 10)
    // Skip live processes (could be a concurrent test run). The current
    // process is alive, so its (not-yet-created) dir is skipped here too.
    if (isProcessAlive(pid)) continue
    try {
      rmSync(join(tmpdir(), name), { recursive: true, force: true })
    } catch {
      void 0
    }
  }
}
