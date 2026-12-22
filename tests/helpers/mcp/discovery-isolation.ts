import { randomUUID } from 'node:crypto'
import { readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Test preload: keeps the MCP socket and discovery file of a test run in a folder of its own.
 *
 * The real ones belong to the Kalka app that may be running. A test server that removed the real
 * discovery file on closing would cut off every MCP client, since nothing else holds the server's
 * token, and one that listened on the real socket would fail with EADDRINUSE. Paths that whoever
 * runs the tests has set are left alone.
 */
const PREFIX = 'kalka-mcp-test-'

/** Named after this process, which tells a later run whether the folder is still in use, with a
 * suffix for when the system reuses the number. Short: macOS allows a socket path 104 bytes. */
export const MCP_TEST_RUNTIME_DIR = join(
  tmpdir(),
  `${PREFIX}${process.pid}-${randomUUID().slice(0, 8)}`
)

/**
 * Whether a process that could not be signaled may still be running. Only ESRCH says that there is
 * none; EPERM, for one, means that it is another user's. Unknown errors count as running, since
 * the answer decides whether a folder is deleted.
 */
export function isAliveFromKillError(error: unknown): boolean {
  return !(error instanceof Error && 'code' in error && error.code === 'ESRCH')
}

export function isProcessAlive(pid: number): boolean {
  try {
    return process.kill(pid, 0)
  } catch (error) {
    return isAliveFromKillError(error)
  }
}

/** The process a leftover folder was named after, or `null` for a folder that is not ours. */
function ownerOf(folder: string): number | null {
  const owner = /^(\d+)(?:-[a-f\d-]+)?$/.exec(
    folder.startsWith(PREFIX) ? folder.slice(PREFIX.length) : ''
  )
  return owner && Number(owner[1])
}

/** Removes what crashed runs left, at the start, because Bun does not reliably announce the end. */
function sweepLeftovers(): void {
  for (const folder of readdirSync(tmpdir())) {
    const owner = ownerOf(folder)
    if (owner === null || isProcessAlive(owner)) continue
    rmSync(join(tmpdir(), folder), { recursive: true, force: true })
  }
}

process.env.KALKA_MCP_SOCKET ||= join(MCP_TEST_RUNTIME_DIR, 'mcp.sock')
if (!process.env.KALKA_MCP_DISCOVERY_PATH) {
  process.env.KALKA_MCP_DISCOVERY_PATH = join(MCP_TEST_RUNTIME_DIR, 'mcp.json')
  try {
    sweepLeftovers()
    // oxlint-disable-next-line kalka/no-silent-catch -- Another run may be sweeping too, or a folder be another user's; the tests do not need it.
  } catch {}
}
