import * as v from 'valibot'

import type { ToolCapability } from '@kalka/core/tools'

import type { MCPToolScope } from '#mcp/tool/scope'

export type { ToolCapability }

const CAPABILITIES = [
  'document:read',
  'document:write',
  'filesystem:read',
  'filesystem:write',
  'settings:read',
  'settings:write',
  'network:access',
  'code:execute'
] as const satisfies readonly ToolCapability[]

/** A tool as the app lists it in its settings, and as `/health` reports it. */
const Descriptor = v.object({
  name: v.pipe(v.string(), v.nonEmpty()),
  description: v.string(),
  effect: v.picklist(['read', 'write']),
  /** `eval` tools need scripts allowed, and `filesystem` ones a root for files. */
  availability: v.picklist(['default', 'eval', 'filesystem']),
  capabilities: v.array(v.picklist(CAPABILITIES)),
  /** Whether the policy lets clients use it. */
  enabled: v.boolean()
})
export type ToolDescriptor = v.InferOutput<typeof Descriptor>
export type ToolEffect = ToolDescriptor['effect']
export type ToolAvailability = ToolDescriptor['availability']

export interface ToolPolicy {
  allowEval: boolean
  disabledTools: string[]
  /** What clients can reach; see `MCPToolScope`. */
  scope: MCPToolScope
}

/** The descriptor in what a server sent, or `null` when this version cannot read it. */
export function parseToolDescriptor(value: unknown): ToolDescriptor | null {
  const { success, output } = v.safeParse(Descriptor, value)
  return success ? output : null
}

/** Who sends a session's tool calls: any MCP client, or an ACP or Pi harness chat in the app. */
export const MCP_AGENT_KINDS = ['mcp', 'acp', 'harness'] as const
export type MCPAgentKind = (typeof MCP_AGENT_KINDS)[number]

/** The session tool calls come from, so the app can show the client as an agent at work. */
export interface MCPAgentSession {
  id: string
  kind: MCPAgentKind
  /** The client reaches Kalka through a Kalka server's relay, from outside this computer. */
  remote?: boolean
  /** The agent looks and changes nothing, as the person asked of the app's own chat. */
  readOnly?: boolean
}
