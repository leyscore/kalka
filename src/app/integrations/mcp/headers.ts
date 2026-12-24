import { recordFailure } from '@/app/diagnostics'
import { appCredentialServices } from '@/app/settings/credentials/app'

import { isOAuthConnection, oauthAccessToken } from './oauth'
import type { MCPConnection } from './types'

/** What the connection signs in with now, or null when its server asks for nothing. */
async function accessToken(connection: MCPConnection): Promise<string | null> {
  if (isOAuthConnection(connection)) return oauthAccessToken(connection)
  const { authentication } = connection
  if (authentication.type !== 'bearer') return null
  const saved = await appCredentialServices.resolver.resolve(authentication.credentialRef)
  if (saved) return saved
  throw new Error('MCP connection needs a bearer token')
}

/** The headers an HTTP connection sends. An OAuth sign-in that expired is refreshed first. */
export async function mcpConnectionHeaders(
  connection: MCPConnection
): Promise<Record<string, string>> {
  try {
    const token = await accessToken(connection)
    return token === null ? {} : { Authorization: `Bearer ${token}` }
  } catch (error) {
    recordFailure('mcp.connection.failed', { operation: 'connect' }, error)
    throw error
  }
}
