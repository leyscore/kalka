import { randomBytes } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'

import * as v from 'valibot'

import { errorCode, errorMessage } from '#mcp/json'
import { MCP_TOOL_SCOPES, type MCPToolScope } from '#mcp/tool/scope'
import { getDiscoveryPath } from '#mcp/transport/paths'

/**
 * What a running server tells clients about itself, in a file only the user can read. It holds the
 * auth token in plain text, so the file must not be synced or backed up unencrypted.
 */
export interface DiscoveryInfo {
  pid: number
  /** `null` on Windows, where the server listens on TCP alone. */
  socketPath: string | null
  /** 0 when the server does not listen on TCP. */
  httpPort: number
  authRequired: boolean
  authToken: string | null
  version: string
  /** Tells apart two servers that a process ID, a port, and a token do not. */
  startedAt: string
  disabledTools?: string[]
  /** What MCP clients can reach; stdio clients started outside the app follow it. */
  scope?: MCPToolScope
}

const whole = (min: number, max = Number.MAX_SAFE_INTEGER) =>
  v.pipe(v.number(), v.integer(), v.minValue(min), v.maxValue(max))

const DiscoveryFile = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    pid: whole(1),
    socketPath: v.nullable(v.pipe(v.string(), v.nonEmpty())),
    httpPort: whole(0, 65_535),
    authRequired: v.boolean(),
    authToken: v.nullable(v.string()),
    version: v.string(),
    startedAt: v.string(),
    disabledTools: v.optional(v.array(v.string()), () => []),
    scope: v.optional(v.picklist(MCP_TOOL_SCOPES), 'document')
  })
) satisfies v.GenericSchema<string, DiscoveryInfo>

/** What a discovery file says, or `null` when it is not one. */
export function parseDiscoveryInfo(raw: string): DiscoveryInfo | null {
  const { success, output } = v.safeParse(DiscoveryFile, raw)
  return success ? output : null
}

/** Whether a process runs under `pid`. One the user may not signal runs all the same. */
export function isProcessAlive(pid: number): boolean {
  try {
    return process.kill(pid, 0)
  } catch (error) {
    return errorCode(error) !== 'ESRCH'
  }
}

/** The discovery file as it is on disk, even when the server that wrote it is gone. */
export async function readDiscoveryRecord(): Promise<DiscoveryInfo | null> {
  return parseDiscoveryInfo(await readFile(await getDiscoveryPath(), 'utf8'))
}

/** The running server, or `null` when none has left a file or the one that did has ended. */
export async function readDiscoveryFile(): Promise<DiscoveryInfo | null> {
  try {
    const info = await readDiscoveryRecord()
    return info && isProcessAlive(info.pid) ? info : null
  } catch (error) {
    if (errorCode(error) !== 'ENOENT') {
      process.stderr.write(`  Discovery: read warning (${errorMessage(error)})\n`)
    }
    return null
  }
}

/** Replaces the file in one step, so a reader never sees half of it, nor two writers' mix. */
export async function writeDiscoveryFile(info: DiscoveryInfo): Promise<void> {
  const path = await getDiscoveryPath()
  const draft = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(draft, JSON.stringify(info, null, 2), { mode: 0o600 })
    await rename(draft, path)
  } catch (error) {
    await rm(draft, { force: true }).catch(() => undefined)
    throw error
  }
}

export async function removeDiscoveryFile(): Promise<void> {
  await rm(await getDiscoveryPath(), { force: true })
}
