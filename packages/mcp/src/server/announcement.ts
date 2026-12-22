import { isEqual } from 'es-toolkit'

import { errorMessage } from '#mcp/json'
import type { Cleanup } from '#mcp/server/shutdown'
import {
  parseDiscoveryInfo,
  readDiscoveryRecord,
  removeDiscoveryFile,
  writeDiscoveryFile,
  type DiscoveryInfo
} from '#mcp/transport/discovery'

/** Lets clients find this server, until the function it returns is called. */
export async function announce(
  server: Omit<DiscoveryInfo, 'pid' | 'startedAt' | 'authRequired'>
): Promise<Cleanup> {
  const info: DiscoveryInfo = {
    ...server,
    pid: process.pid,
    authRequired: server.authToken !== null,
    startedAt: new Date().toISOString()
  }
  await writeDiscoveryFile(info)
  const written = parseDiscoveryInfo(JSON.stringify(info))

  return async () => {
    try {
      // A server started since has put its own file there, which must stay.
      const current = await readDiscoveryRecord().catch(() => null)
      if (current && isEqual(current, written)) await removeDiscoveryFile()
    } catch (error) {
      process.stderr.write(`  Discovery: cleanup warning (${errorMessage(error)})\n`)
    }
  }
}
