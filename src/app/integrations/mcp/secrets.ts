import { appCredentialServices } from '@/app/settings/credentials/app'
import { credentialRef } from '@/app/settings/credentials/reference'
import type { CredentialRef, CredentialStatus } from '@/app/settings/credentials/types'

import type {
  MCPAuthentication,
  MCPAuthenticationType,
  MCPConnectionID,
  MCPTransportType
} from './types'

type MCPSecretType = Exclude<MCPAuthenticationType, 'none'>

/**
 * What each kind of secret is stored under. Every kind has its own place, so switching from one
 * to another never reads the other's value.
 */
const SECRET_FIELDS: Record<MCPSecretType, string> = {
  bearer: 'bearer-token',
  oauth: 'oauth',
  env: 'env'
}
const SECRET_TYPES: readonly MCPSecretType[] = ['bearer', 'oauth', 'env']

export function mcpCredentialRef(id: MCPConnectionID, type: MCPSecretType): CredentialRef {
  return credentialRef('mcp', SECRET_FIELDS[type], id)
}

export function mcpConnectionCredentialRef(id: MCPConnectionID): CredentialRef {
  return mcpCredentialRef(id, 'bearer')
}

/** How a connection may sign in; a server on this computer takes its secrets as environment. */
export function mcpAuthenticationTypes(
  transport: MCPTransportType
): readonly MCPAuthenticationType[] {
  return transport === 'stdio' ? ['none', 'env'] : ['none', 'bearer', 'oauth']
}

/** The authentication of a connection that asks for `type`, or none where it cannot be used. */
export function mcpAuthentication(
  id: MCPConnectionID,
  transport: MCPTransportType,
  type: MCPAuthenticationType
): MCPAuthentication {
  if (type === 'none' || !mcpAuthenticationTypes(transport).includes(type)) return { type: 'none' }
  return { type, credentialRef: mcpCredentialRef(id, type) }
}

/** Saves the secret a connection's form edits, or takes the saved one away when it is blank. */
export async function setMCPConnectionCredential(
  id: MCPConnectionID,
  typed: string,
  type: 'bearer' | 'env' = 'bearer'
): Promise<void> {
  const place = mcpCredentialRef(id, type)
  const secret = typed.trim()
  if (secret) await appCredentialServices.manager.set(place, secret)
  else await appCredentialServices.manager.clear(place)
}

export function mcpConnectionCredentialStatus(
  id: MCPConnectionID,
  type: MCPSecretType = 'bearer'
): Promise<CredentialStatus> {
  return appCredentialServices.manager.status(mcpCredentialRef(id, type))
}

/** Forgets every secret a connection may have had, the kinds it no longer uses included. */
export async function clearMCPConnectionCredentials(id: MCPConnectionID): Promise<void> {
  const { manager } = appCredentialServices
  await Promise.all(SECRET_TYPES.map((type) => manager.clear(mcpCredentialRef(id, type))))
}
