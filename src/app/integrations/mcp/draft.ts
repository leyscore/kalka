import { validateMCPConnectionURL } from './address'
import { formatCommandLine, parseCommandLine } from './command-line'
import { MCP_COMMAND_MAX_LENGTH } from './saved'
import type { MCPConnection, MCPConnectionDraft, MCPTransport } from './types'

const BLANK: MCPConnectionDraft = {
  id: null,
  name: '',
  transportType: 'streamable-http',
  url: '',
  command: '',
  enabled: false,
  authenticationType: 'none'
}

/** The form of a connection: one that is saved, or a blank one, off until the person says so. */
export function createMCPConnectionDraft(connection?: MCPConnection): MCPConnectionDraft {
  if (!connection) return { ...BLANK }
  const { id, name, enabled, transport, authentication } = connection
  return {
    ...BLANK,
    id,
    name,
    enabled,
    transportType: transport.type,
    authenticationType: authentication.type,
    ...(transport.type === 'stdio'
      ? { command: formatCommandLine(transport) }
      : { url: transport.url })
  }
}

/** The transport a draft describes, or an error naming what is wrong with it. */
export function draftTransport({ transportType, url, command }: MCPConnectionDraft): MCPTransport {
  if (transportType === 'streamable-http') {
    return { type: transportType, url: validateMCPConnectionURL(url.trim()).href }
  }
  const line = command.length <= MCP_COMMAND_MAX_LENGTH ? parseCommandLine(command.trim()) : null
  if (!line) throw new Error('Enter the command that starts the server')
  return { type: transportType, ...line }
}
