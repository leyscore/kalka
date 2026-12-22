import * as v from 'valibot'

import type { ToolCapability } from '@kalka/core/tools'

import type { MCPToolScope } from '#mcp/tool/scope'

export type { ToolCapability }

/** Every capability, once each: leaving one out does not compile. */
const CAPABILITIES: Record<ToolCapability, true> = {
  'code:execute': true,
  'network:access': true,
  'document:read': true,
  'document:write': true,
  'settings:read': true,
  'settings:write': true,
  'filesystem:read': true,
  'filesystem:write': true
}
const capability = v.picklist(Object.keys(CAPABILITIES) as ToolCapability[])

/** A tool as the app lists it in its settings, and as `/health` reports it. */
const Descriptor = v.object({
  name: v.pipe(v.string(), v.nonEmpty()),
  description: v.string(),
  effect: v.picklist(['read', 'write']),
  /** `eval` tools need scripts allowed, and `filesystem` ones a root for files. */
  availability: v.picklist(['default', 'eval', 'filesystem']),
  capabilities: v.array(capability),
  /** Whether the policy lets clients use it. */
  enabled: v.boolean()
})
export type ToolDescriptor = v.InferOutput<typeof Descriptor>
export type ToolEffect = ToolDescriptor['effect']
export type ToolAvailability = ToolDescriptor['availability']

/** What the user lets clients do. */
export interface ToolPolicy {
  scope: MCPToolScope
  /** Tools turned off one by one, by name. */
  disabledTools: string[]
  /** Whether clients may run scripts. */
  allowEval: boolean
}

/** The descriptor in what a server sent, or `null` when this version cannot read it. */
export function parseToolDescriptor(value: unknown): ToolDescriptor | null {
  const { success, output } = v.safeParse(Descriptor, value)
  return success ? output : null
}

/** Chats in the app that call tools through MCP: an ACP agent's, or the Pi harness's. */
const CHAT_KINDS = ['acp', 'harness'] as const

/** Who sends a session's tool calls: one of those chats, or any other client. */
export const MCP_AGENT_KINDS = ['mcp', ...CHAT_KINDS] as const
export type MCPAgentKind = (typeof MCP_AGENT_KINDS)[number]

/** The session tool calls come from, so the app can show the client as an agent at work. */
export interface MCPAgentSession {
  kind: MCPAgentKind
  /** The client reaches Kalka through a Kalka server's relay, from outside this computer. */
  remote?: boolean
  /** The agent looks and changes nothing, as the person asked of the app's own chat. */
  readOnly?: boolean
  id: string
}
