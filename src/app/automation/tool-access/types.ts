import type { ToolDescriptor } from '@kalka/mcp/tools'

/** Whose tools a list of switches is for: the chat's, or those of MCP clients. */
export type ToolAccessTarget = 'ai' | 'mcp'

/** What a switch shows of a tool, whether it comes from the app or from a running server. */
export type ToolAccessEntry = Pick<ToolDescriptor, 'name' | 'description' | 'effect'>

/** Tools with the same effect, under one switch of their own. */
export interface ToolAccessGroup extends Pick<ToolAccessEntry, 'effect'> {
  /** The effect's translated name. */
  label: string
  tools: ToolAccessEntry[]
  enabled: boolean
  /** Mixed when only some of the tools are on. */
  state: 'idle' | 'mixed'
}
