/** Public package API. The HTTP executable only imports the listener at startup. */
export { MCP_VERSION, startServer, type ServerHandle, type ServerOptions } from './http'
export { fail, ok, type MCPContent, type MCPResult } from '#mcp/result'

export type { RPCSender } from '#mcp/json'
export { MCP_AGENT_KINDS, type MCPAgentKind, type MCPAgentSession } from '#mcp/tool/metadata'
export {
  registerTools,
  type RegisterToolsOptions,
  type ToolRegistration
} from '#mcp/tool/registration'
