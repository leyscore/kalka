import { isEqual, uniqBy } from 'es-toolkit'
import { attempt } from 'es-toolkit/util'
import * as v from 'valibot'

import { validateMCPConnectionURL } from './address'
import { isReservedMCPConnectionName } from './built-in'
import { mcpAuthentication } from './secrets'
import type {
  MCPAuthentication,
  MCPConnection,
  MCPConnectionID,
  MCPConnectionSettings
} from './types'

export const MCP_CONNECTION_NAME_MAX_LENGTH = 80
export const MCP_COMMAND_MAX_LENGTH = 4096

/** The id names the connection's secrets in the credential store, so it holds nothing else. */
export function isMCPConnectionID(id: unknown): id is MCPConnectionID {
  return typeof id === 'string' && /^mcp-[a-z0-9._-]{1,60}$/.test(id)
}

const ServerAddress = v.pipe(
  v.string(),
  v.trim(),
  v.check((address) => attempt(() => validateMCPConnectionURL(address))[0] === null)
)
const CommandWord = v.pipe(v.string(), v.maxLength(MCP_COMMAND_MAX_LENGTH))

const SavedAuthentication = v.object({
  type: v.picklist(['bearer', 'oauth', 'env']),
  credentialRef: v.record(v.string(), v.string())
})

const SavedConnection = v.object({
  id: v.custom<MCPConnectionID>(isMCPConnectionID),
  name: v.pipe(
    v.string(),
    v.trim(),
    v.nonEmpty(),
    v.transform((name) => name.slice(0, MCP_CONNECTION_NAME_MAX_LENGTH))
  ),
  enabled: v.fallback(v.boolean(), false),
  transport: v.variant('type', [
    v.object({ type: v.literal('streamable-http'), url: ServerAddress }),
    v.object({
      type: v.literal('stdio'),
      command: v.pipe(CommandWord, v.trim(), v.nonEmpty()),
      args: v.fallback(v.array(CommandWord), [])
    })
  ]),
  authentication: v.optional(v.unknown())
})

const SavedSettings = v.object({ version: v.literal(1), connections: v.array(v.unknown()) })

/**
 * Settings can be edited outside Kalka: a connection that points at a secret other than its own
 * loses it, or it could send another server's token to its address.
 */
function ownAuthentication(
  saved: unknown,
  { id, transport }: Pick<MCPConnection, 'id' | 'transport'>
): MCPAuthentication {
  const parsed = v.safeParse(SavedAuthentication, saved)
  if (!parsed.success) return { type: 'none' }
  const own = mcpAuthentication(id, transport.type, parsed.output.type)
  return isEqual(own, parsed.output) ? own : { type: 'none' }
}

function readConnection(saved: unknown): MCPConnection[] {
  const parsed = v.safeParse(SavedConnection, saved)
  if (!parsed.success || isReservedMCPConnectionName(parsed.output.name)) return []
  const { authentication, ...connection } = parsed.output
  return [{ ...connection, authentication: ownAuthentication(authentication, connection) }]
}

/** Saved settings as they can be used: what cannot is left out, and the first of a name stays. */
export function parseMCPConnectionSettings(saved: unknown): MCPConnectionSettings {
  const parsed = v.safeParse(SavedSettings, saved)
  const usable = parsed.success ? parsed.output.connections.flatMap(readConnection) : []
  const named = uniqBy(
    uniqBy(usable, ({ id }) => id),
    ({ name }) => name.toLowerCase()
  )
  return { version: 1, connections: named }
}
