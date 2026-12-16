import * as v from 'valibot'

import type { ToolCapability } from '@kalka/core/tools'

import type { MCPToolScope } from '#mcp/tool/scope'
export type { ToolCapability } from '@kalka/core/tools'

const TOOL_EFFECTS = ['read', 'write'] as const
const TOOL_AVAILABILITIES = ['default', 'eval', 'filesystem'] as const
const TOOL_CAPABILITIES = [
  'document:read',
  'document:write',
  'filesystem:read',
  'filesystem:write',
  'network:access',
  'code:execute',
  'settings:read',
  'settings:write'
] as const satisfies readonly ToolCapability[]

export type ToolEffect = (typeof TOOL_EFFECTS)[number]
export type ToolAvailability = (typeof TOOL_AVAILABILITIES)[number]

const toolDescriptorSchema = v.object({
  name: v.pipe(v.string(), v.minLength(1)),
  description: v.string(),
  effect: v.picklist(TOOL_EFFECTS),
  availability: v.picklist(TOOL_AVAILABILITIES),
  capabilities: v.array(v.picklist(TOOL_CAPABILITIES)),
  enabled: v.boolean()
})

export type ToolDescriptor = v.InferOutput<typeof toolDescriptorSchema>

export interface ToolPolicy {
  allowEval: boolean
  disabledTools: string[]
  /** What clients can reach; see `MCPToolScope`. */
  scope: MCPToolScope
}

export function parseToolDescriptor(value: unknown): ToolDescriptor | null {
  const parsed = v.safeParse(toolDescriptorSchema, value)
  return parsed.success ? parsed.output : null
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
}
