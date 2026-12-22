import { ALL_TOOLS, isToolExposed, toolChangesDocument, type ToolDef } from '@kalka/core/tools'

import type { ToolDescriptor } from '#mcp/tool/metadata'
import { SERVER_TOOLS, type ServerTool } from '#mcp/tool/server-tools'

/** Core's tools that MCP clients are offered. */
export function getMCPToolDefinitions(): ToolDef[] {
  return ALL_TOOLS.filter((def) => isToolExposed(def, 'mcp'))
}

/** The server's own tools; some need a root for files. */
export function getServerTools(hasRoot: boolean): ServerTool[] {
  return SERVER_TOOLS.filter(({ availability }) => hasRoot || availability !== 'filesystem')
}

export function describeCoreTool(def: ToolDef): ToolDescriptor {
  const { name, description, availability, capabilities } = def
  return {
    name,
    description,
    effect: toolChangesDocument(def) ? 'write' : 'read',
    availability,
    capabilities: [...capabilities],
    enabled: true
  }
}

export function describeServerTool(tool: ServerTool): ToolDescriptor {
  const { name, description, effect, availability, capabilities } = tool
  return { name, description, effect, availability, capabilities, enabled: true }
}

/** What the app shows of each tool, so that the user can turn it off. */
export function createToolDescriptors(filesystemEnabled: boolean): ToolDescriptor[] {
  return [
    ...getMCPToolDefinitions().map(describeCoreTool),
    ...getServerTools(filesystemEnabled).map(describeServerTool)
  ]
}
