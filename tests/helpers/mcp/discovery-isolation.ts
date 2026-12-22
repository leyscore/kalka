import { randomUUID } from 'node:crypto'
import { readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Runs before every test file (`bunfig.toml`), so that no test touches the MCP files of a Kalka
 * that is running on this machine: its discovery file holds the only copy of its token, and its
 * socket cannot be opened twice. The server reads where to put both from these two variables, in
 * `packages/mcp/src/transport/paths.ts`; values that are already set are kept.
 *
 * The folder belongs to this process alone. Its name is short because macOS allows 104 bytes for
 * the path of a socket, and has a random part because process ids are used again.
 */
const PREFIX = 'kalka-mcp-test-'

export const MCP_TEST_RUNTIME_DIR = join(
  tmpdir(),
  `${PREFIX}${process.pid}-${randomUUID().slice(0, 8)}`
)

const isOwnFolder = !process.env.KALKA_MCP_DISCOVERY_PATH
process.env.KALKA_MCP_DISCOVERY_PATH ||= join(MCP_TEST_RUNTIME_DIR, 'mcp.json')
process.env.KALKA_MCP_SOCKET ||= join(MCP_TEST_RUNTIME_DIR, 'mcp.sock')

/**
 * What the error of `process.kill(pid, 0)` tells. Only ESRCH says that there is no such process;
 * EPERM is someone else's, and anything unknown counts as alive, since folders get deleted on it.
 */
export function isAliveFromKillError(error: unknown): boolean {
  return !(error instanceof Error && 'code' in error && error.code === 'ESRCH')
}

export function isProcessAlive(pid: number): boolean {
  try {
    // Signal 0 only asks whether the process could get one.
    return process.kill(pid, 0)
  } catch (error) {
    return isAliveFromKillError(error)
  }
}

/** Bun does not always tell when a run ends, so each run removes the folders of ended ones. */
function removeFoldersOfEndedRuns(): void {
  const folders = readdirSync(tmpdir()).filter((name) => name.startsWith(PREFIX))
  for (const folder of folders) {
    const [pid] = folder.slice(PREFIX.length).split('-')
    if (!/^\d+$/.test(pid) || isProcessAlive(Number(pid))) continue
    try {
      rmSync(join(tmpdir(), folder), { recursive: true, force: true })
      // oxlint-disable-next-line kalka/no-silent-catch -- Another user's folder, or a run that removes the same one: no reason to stop the tests.
    } catch {
      continue
    }
  }
}

if (isOwnFolder) removeFoldersOfEndedRuns()
