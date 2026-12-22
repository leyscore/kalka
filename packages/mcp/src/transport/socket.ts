import { lstat, rm } from 'node:fs/promises'
import { connect } from 'node:net'

import { errorCode, errorMessage } from '#mcp/json'
import { isProcessAlive, readDiscoveryRecord } from '#mcp/transport/discovery'

const PROBE_TIMEOUT_MS = 1_000
const HEALTH_TIMEOUT_MS = 2_000

/** What connecting to a socket file that nobody listens on fails with. */
const NOBODY_LISTENS = new Set(['ECONNREFUSED', 'ENOENT'])

/**
 * Whether a server listens on the socket. When in doubt, such as with a slow machine or a denied
 * connection, the answer is yes: deleting the socket of a live server would cut off its clients.
 */
function answers(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = connect(path)
    const finish = (listening: boolean) => {
      probe.destroy()
      resolve(listening)
    }
    probe.once('connect', () => finish(true))
    probe.once('error', (error) => finish(!NOBODY_LISTENS.has(errorCode(error) ?? '')))
    probe.setTimeout(PROBE_TIMEOUT_MS, () => finish(true))
  })
}

/**
 * Whether the server that announced this socket still runs. Some runtimes, such as Bun on Linux,
 * refuse socket connections that a live server would take; its TCP port tells better.
 */
async function announcedServerRuns(path: string): Promise<boolean> {
  const info = await readDiscoveryRecord().catch(() => null)
  if (info?.socketPath !== path) return false
  if (info.httpPort === 0) return isProcessAlive(info.pid)
  try {
    await fetch(`http://127.0.0.1:${info.httpPort}/health?tools=0`, {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS)
    })
    return true
  } catch (error) {
    return error instanceof Error && error.name === 'TimeoutError'
  }
}

async function remove(path: string): Promise<void> {
  await rm(path, { force: true }).catch((error) => {
    process.stderr.write(`  Socket: cleanup warning (${errorMessage(error)})\n`)
  })
}

/** Whether the path is free to listen on, once a socket that a dead server left is gone. */
export async function claimSocketPath(path: string): Promise<boolean> {
  const file = await lstat(path).catch((error) => {
    if (errorCode(error) === 'ENOENT') return null
    throw error
  })
  if (!file) return true
  // A mistyped KALKA_MCP_SOCKET may name a real file, which is not ours to delete.
  if (!file.isSocket()) throw new Error(`Refusing to remove non-socket path: ${path}`)
  if ((await answers(path)) || (await announcedServerRuns(path))) return false
  await remove(path)
  return true
}

/** Deletes a socket this process has closed, unless another server has taken its place. */
export async function removeClosedSocket(path: string): Promise<void> {
  if (!(await answers(path))) await remove(path)
}
