import {
  AgentSideConnection,
  ClientSideConnection,
  PROTOCOL_VERSION,
  type Agent,
  type McpServer,
  type Stream
} from '@agentclientprotocol/sdk'

import { buildACPMCPServers } from '@/app/integrations/mcp'

/** An agent that opens one session, does nothing in it, and says which servers it came with. */
class IdleAgent implements Agent {
  readonly #servers = Promise.withResolvers<McpServer[]>()
  readonly servers = this.#servers.promise

  readonly connection: AgentSideConnection

  constructor(stream: Stream) {
    this.connection = new AgentSideConnection(() => this, stream)
  }

  initialize = async () => ({ protocolVersion: PROTOCOL_VERSION })
  authenticate = async () => ({})
  cancel = async () => undefined
  prompt = async () => ({ stopReason: 'end_turn' as const })

  async newSession({ mcpServers }: { mcpServers: McpServer[] }) {
    this.#servers.resolve(mcpServers)
    return { sessionId: 'idle-session' }
  }
}

/** The MCP servers an ACP agent is given, as they arrive over the protocol. */
export async function captureACPSessionMCPServers(): Promise<McpServer[]> {
  const mcpServers = await buildACPMCPServers({ authorizationToken: 'built-in-token' })
  const toAgent = new TransformStream()
  const toApp = new TransformStream()
  const agent = new IdleAgent({ readable: toAgent.readable, writable: toApp.writable })
  const app = new ClientSideConnection(
    () => ({
      requestPermission: async () => ({ outcome: { outcome: 'cancelled' } }),
      sessionUpdate: async () => undefined
    }),
    { readable: toApp.readable, writable: toAgent.writable }
  )
  await app.initialize({ protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} })
  await app.newSession({ cwd: '/tmp', mcpServers })
  return agent.servers
}
