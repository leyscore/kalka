import * as v from 'valibot'

import { serverRequest } from '@/app/collab/server/api'

/** The Kalka server's remote-agent routes (`server/src/agents/routes.ts`). */

export const remoteAgentSchema = v.object({
  id: v.string(),
  clientName: v.string(),
  createdAt: v.number(),
  lastUsedAt: v.nullable(v.number())
})
export type RemoteAgent = v.InferOutput<typeof remoteAgentSchema>

const remoteAgentsSchema = v.object({
  mcpUrl: v.string(),
  connected: v.boolean(),
  grants: v.array(remoteAgentSchema)
})
export type RemoteAgents = v.InferOutput<typeof remoteAgentsSchema>

export const remoteAgentsAPI = {
  list: (base: string, token: string) =>
    serverRequest(base, '/api/me/agents', { token, schema: remoteAgentsSchema }),
  revoke: (base: string, token: string, id: string) =>
    serverRequest(base, `/api/me/agents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      token,
      schema: v.unknown()
    }),
  ticket: (base: string, token: string) =>
    serverRequest(base, '/api/agents/relay-ticket', {
      method: 'POST',
      token,
      schema: v.object({ ticket: v.string() })
    })
}

/** The relay's WebSocket address on a server, for a one-use ticket. */
export function relaySocketURL(base: string, ticket: string): string {
  return `${base.replace(/^http/, 'ws')}/agents/relay?ticket=${encodeURIComponent(ticket)}`
}
