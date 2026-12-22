import {
  AgentSideConnection,
  ClientSideConnection,
  PROTOCOL_VERSION,
  type McpServer
} from '@agentclientprotocol/sdk'

import { buildACPMCPServers } from '@/app/integrations/mcp'

/** The MCP servers that an agent is told of when the app opens a session with it. */
export async function captureACPSessionMCPServers(): Promise<McpServer[]> {
  const [toAgent, toApp] = [new TransformStream(), new TransformStream()]
  const told = Promise.withResolvers<McpServer[]>()

  const agent = new AgentSideConnection(
    () => ({
      initialize: async () => ({ protocolVersion: PROTOCOL_VERSION, agentCapabilities: {} }),
      newSession: async ({ mcpServers }) => {
        told.resolve(mcpServers)
        return { sessionId: 'test-session' }
      },
      authenticate: async () => ({}),
      prompt: async () => ({ stopReason: 'end_turn' }),
      cancel: async () => undefined
    }),
    { readable: toAgent.readable, writable: toApp.writable }
  )
  const app = new ClientSideConnection(
    () => ({
      sessionUpdate: async () => undefined,
      requestPermission: async () => ({ outcome: { outcome: 'cancelled' } })
    }),
    { readable: toApp.readable, writable: toAgent.writable }
  )

  await app.initialize({ protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} })
  const mcpServers = await buildACPMCPServers({ authorizationToken: 'built-in-token' })
  await app.newSession({ cwd: '/tmp', mcpServers })
  if (agent.signal.aborted) throw new Error('The agent hung up')
  return told.promise
}
