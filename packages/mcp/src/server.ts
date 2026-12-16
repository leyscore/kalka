/** Public package API. The HTTP executable only imports the listener at startup. */
export { MCP_VERSION, startServer, type ServerHandle, type ServerOptions } from './http'
export { fail, ok, type MCPContent, type MCPResult } from '#mcp/result'

export {
  MCP_AGENT_KINDS,
  registerTools,
  type MCPAgentKind,
  type MCPAgentSession,
  type RegisterToolsOptions,
  type ToolRegistration,
  type RPCSender
} from '#mcp/tool/registration'
